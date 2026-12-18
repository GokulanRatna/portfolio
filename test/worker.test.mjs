import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import worker from '../src/worker.js'

function setup(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql)
      // SQLite treats numbered placeholders as named parameters.
      let params = {}
      return {
        bind(...values) {
          params = Object.fromEntries(values.map((v,i) => ['?' + (i+1), v]))
          return this
        },
        first: () => stmt.get(params),
        run: () => stmt.run(params),
        all: () => ({results: stmt.all(params)}),
      }
    },
    batch(statements) {
      db.exec('BEGIN')
      try {
        const results = statements.map(s => s.run())
        db.exec('COMMIT')
        return results
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  const origin = 'https://example.test'
  const post = (path, body) => worker.fetch(new Request(origin + '/api/' + path, {
    method: 'POST', headers: {origin, authorization: 'Bearer test'},
    body: JSON.stringify(body),
  }), {DB, METRICS_TOKEN: 'test'})
  return {db, DB, post}
}

test('visibility defaults to public only on insert', async t => {
  const {db, post} = setup(t)
  const write = async metrics => assert.equal((await post('metrics', {metrics})).status, 200)
  await write([{key:'a', value:1, public:false}])
  await write([{key:'a', value:2}, {key:'b', value:3}])
  assert.deepEqual(db.prepare('SELECT * FROM metrics ORDER BY key').all().map(r => [r.value,r.public]), [[2,0],[3,1]])
  await write([{key:'a', value:4, public:true}])
  assert.equal(db.prepare("SELECT public FROM metrics WHERE key='a'").get().public, 1)
})

test('game increment includes a competing write and records the result', async t => {
  const {db, DB, post} = setup(t)
  const play = async () => assert.equal((await post('scores', {score:0})).status, 200)
  await play()
  db.exec('DELETE FROM hits')
  // Another game commits immediately before our batch, after any stale read.
  const batch = DB.batch
  DB.batch = statements => {
    db.exec("UPDATE metrics SET value=value+1 WHERE key='snake.games'")
    return batch(statements)
  }
  await play()
  assert.equal(db.prepare("SELECT value FROM metrics WHERE key='snake.games'").get().value, 3)
  assert.deepEqual(db.prepare("SELECT value FROM points WHERE key='snake.games' ORDER BY rowid").all().map(r => r.value), [1,3])
})

test('stored excludes skipped entries', async t => {
  const {db, post} = setup(t)
  const response = await post('metrics', {metrics:[null, {key:'!',value:1}, {key:'ok',value:2}]})
  assert.deepEqual(await response.json(), {ok:true, stored:1})
  assert.equal(db.prepare('SELECT count(*) AS n FROM points').get().n, 1)
})

test('only multiples of ten score', async t => {
  const {post} = setup(t)
  for (const score of [11, 10.5, 60]) {
    assert.equal((await post('scores', {score, name:'ABC'})).status, score === 60 ? 200 : 400)
  }
})

const OWNER = 'test-only-password-1234'
function owner(t, key = OWNER) {
  const ctx = setup(t), env = {DB: ctx.DB, METRICS_TOKEN: 'test', OWNER_KEY: key}
  const origin = 'https://example.test'
  const call = (path, {method = 'GET', body, cookie = '', from = origin} = {}) => {
    ctx.db.exec('DELETE FROM hits')
    return worker.fetch(new Request(origin + path, {method, headers: {origin: from, cookie}, body: body && JSON.stringify(body)}), env)
  }
  const login = (password, from) => call('/api/owner/login', {method: 'POST', body: {password}, from})
  return {...ctx, env, call, login}
}
const cookieOf = r => r.headers.get('set-cookie').split(';')[0]

test('private metrics and history need sign-in; the public API never shows them', async t => {
  const {post, call, login} = owner(t)
  await post('metrics', {metrics: [{key:'secret',value:7,public:false},{key:'open',value:1}]})
  assert.equal((await call('/api/owner/metrics')).status, 401)
  const cookie = cookieOf(await login(OWNER))
  const mine = await (await call('/api/owner/metrics', {cookie})).json()
  assert.deepEqual(mine.metrics.map(m => [m.key, m.public]), [['open',1],['secret',0]])
  assert.equal(mine.series.secret[0][1], 7)
  const everyone = JSON.stringify(await (await call('/api/metrics', {cookie})).json())
  assert.ok(everyone.includes('open') && !everyone.includes('secret'))
})

test('bad sign-ins set no cookie', async t => {
  const {call, login} = owner(t)
  for (const [r, status] of [[await login('wrong'),401],[await login(undefined),401],[await login([OWNER]),401],
    [await login(OWNER,'https://evil.test'),403]]) {
    assert.equal(r.status, status)
    assert.equal(r.headers.get('set-cookie'), null)
  }
  const good = (await login(OWNER)).headers.get('set-cookie')
  for (const flag of ['HttpOnly','Secure','SameSite=Strict','Path=/']) assert.ok(good.includes(flag), flag)
})

test('forged, altered, expired and outdated cookies are refused', async t => {
  const {call, login, env} = owner(t)
  const cookie = cookieOf(await login(OWNER)), ok = async c => (await call('/api/owner/metrics', {cookie: c})).status
  assert.equal(await ok('other=1; ' + cookie), 200)
  const [expires, sig] = cookie.split('=')[1].split('.')
  for (const bad of [`${+expires+1}.${sig}`, `${expires}.${'0'.repeat(64)}`, `${expires}.`, ''])
    assert.equal(await ok('__Host-owner=' + bad), 401, bad)
  const real = Date.now
  Date.now = () => real() + 31 * 86400_000
  try { assert.equal(await ok(cookie), 401) } finally { Date.now = real }
  env.OWNER_KEY = OWNER + '-changed'
  assert.equal(await ok(cookie), 401)
})

test('sign-in stays shut without a strong password, and is rate limited', async t => {
  for (const key of [undefined, '', 'short']) {
    const {login, env} = owner(t)
    env.OWNER_KEY = key
    assert.equal((await login(key ?? '')).status, 503)
  }
  const {env, login} = owner(t)
  await login('wrong')
  const again = await worker.fetch(new Request('https://example.test/api/owner/login',
    {method:'POST', headers:{origin:'https://example.test'}, body: JSON.stringify({password: OWNER})}), env)
  assert.equal(again.status, 429)
})

test('live jobs: token to write, sign-in to read, endings stick', async t => {
  const {env, post, call, login} = owner(t), id = 'a'.repeat(32)
  assert.equal((await call('/api/live', {method:'POST', body:{id,worker:'codex',state:'running'}})).status, 401)
  assert.equal((await call('/api/owner/live')).status, 401)
  for (const bad of [{}, {id:'x',worker:'codex',state:'running'}, {id,worker:'gpt',state:'running'}, {id,worker:'codex',state:'paused'}])
    assert.equal((await post('live', bad)).status, 400)
  const send = async b => assert.equal((await post('live', {id, worker:'codex', label:'x'.repeat(99), prompt:'never store', ...b})).status, 200)
  await send({state:'running'})
  await send({state:'done', secs:5})
  await send({state:'running'})
  await post('live', {id:'b'.repeat(32), worker:'local', state:'failed', secs:30})
  const cookie = cookieOf(await login(OWNER))
  const {now, jobs} = await (await call('/api/owner/live', {cookie})).json()
  const a = jobs.find(j => j.id === id), b = jobs.find(j => j.worker === 'local')
  assert.equal(a.state, 'done'); assert.ok(a.ended); assert.equal(a.label.length, 60)
  assert.ok(!JSON.stringify(jobs).includes('never store'))
  assert.ok(Math.abs(b.ended - b.started - 30) <= 1 && now >= b.ended)
})
