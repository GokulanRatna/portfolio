import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {registerHooks} from 'node:module'
import {MAX_TICKS} from '../src/replay.js'

// Cloudflare gives a .wasm import as a compiled module; do the same here.
registerHooks({load: (url, context, next) => url.endsWith('.wasm')
  ? {format: 'module', shortCircuit: true, source: `import {readFileSync} from 'node:fs'
      export default new WebAssembly.Module(readFileSync(new URL(${JSON.stringify(url)})))`}
  : next(url, context)})
const {default: worker} = await import('../src/worker.js')
const wasm = new WebAssembly.Module(readFileSync(new URL('../public/snake.wasm', import.meta.url)))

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
        run: () => ({meta: {changes: Number(stmt.run(params).changes)}}),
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
  const play = async () => assert.equal((await post('scores', {})).status, 200)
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

// Wander until the game ends, keeping the record a browser would send.
function play(seed) {
  const game = new WebAssembly.Instance(wasm).exports, turns = []
  let r = seed >>> 0
  game.snake_reset(seed)
  for (let tick = 0; ; tick++) {
    r = (Math.imul(r, 1103515245) + 12345) >>> 0
    const dir = (r >>> 16) % 4
    if (tick % 9 === 8 && game.snake_steer(dir)) turns.push(tick, dir)
    if (!game.snake_tick()) return {score: game.snake_score(), turns}
  }
}

test('leaderboard scores come from replaying the run, once', async t => {
  const {db, env, post, call} = owner(t)
  let start, game
  do { start = await (await call('/api/snake/run')).json(); game = play(start.seed) } while (!game.score)
  const send = body => { db.exec("DELETE FROM hits WHERE ip NOT LIKE 'run:%'"); return post('scores', {name:'ABC', ...body}) }
  const {run} = start, {turns, score} = game
  const other = await (await call('/api/snake/run')).json()
  const bad = [{score: 9990}, {run, score: 9990}, {run, turns: [0, 3]}, {run, turns: [1, 0, 0, 1]}, {run, turns: [0]},
    {run, turns: [...turns, 30000, 0]}, {run: run.replace(/^\d+/, '7'), turns}, {run: run.slice(0, -1) + (run.endsWith('0') ? '1' : '0'), turns}, {run: null, turns}]
  for (const body of bad) assert.equal((await send(body)).status, 400, JSON.stringify(body))
  assert.equal((await send({run, turns, name: '!!!'})).status, 400, 'unusable initials')
  db.exec('ALTER TABLE scores RENAME TO gone')
  assert.equal((await send({run, turns})).status, 500, 'database trouble')
  db.exec('ALTER TABLE gone RENAME TO scores')
  assert.equal((await send({run, turns, score: 9990})).status, 200, 'the failed save did not use up the run')
  assert.equal((await send({run, turns})).status, 409, 'same run twice')
  const real = Date.now
  Date.now = () => real() + 13 * 3600_000
  try { assert.equal((await send({run: other.run, turns: play(other.seed).turns})).status, 400, 'expired') } finally { Date.now = real }
  assert.deepEqual(db.prepare('SELECT name,score FROM scores').all().map(r => [r.name, r.score]), [['ABC', score]])
  assert.equal(db.prepare('SELECT build FROM scores').get().build, 'c', 'no build field is stored as c')
  db.exec("UPDATE scores SET build = NULL")
  assert.equal((await (await call('/api/scores')).json()).top[0].build, 'c', 'NULL reads as c')
  let again, g2
  do { again = await (await call('/api/snake/run')).json(); g2 = play(again.seed) } while (!g2.score)
  assert.equal((await send({run: again.run, turns: g2.turns, build: 'py'})).status, 200)
  assert.ok((await (await call('/api/scores')).json()).top.some(r => r.build === 'py'), 'py round-trips')
})

test('the longest run allowed replays within the free plan\'s 10 ms', () => {
  const games = []
  let ticks = 0
  for (let seed = 1; ticks < MAX_TICKS; seed++) {
    const {turns} = play(seed)
    games.push([seed, turns])
    ticks += turns.at(-2) ?? 0  // a little under the true length
  }
  // Time only the ticks: one long run starts the engine once, not once per game.
  const game = new WebAssembly.Instance(wasm).exports
  const all = () => {
    for (const [seed, turns] of games) {
      game.snake_reset(seed)
      for (let tick = 0, next = 0, alive = 1; alive; tick++) {
        if (turns[next] === tick) { game.snake_steer(turns[next + 1]); next += 2 }
        alive = game.snake_tick()
      }
    }
  }
  const times = Array.from({length: 7}, () => { const t0 = performance.now(); all(); return performance.now() - t0 })
  const ms = Math.min(...times)
  console.log(`${ticks} ticks in ${ms.toFixed(1)} ms`)
  assert.ok(ms < 10)
})

test('two requests at once share one rate-limit slot', async t => {
  const {post} = setup(t)
  const all = await Promise.all([post('scores', {}), post('scores', {})])
  assert.deepEqual(all.map(r => r.status).sort(), [200, 429])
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

test('the owner password works under the name it was saved as, and OWNER_KEY wins if both exist', async t => {
  const {env, call, login} = owner(t)
  delete env.OWNER_KEY
  assert.equal((await login(OWNER)).status, 503)
  env.Ownerkey = 'too-short'
  assert.equal((await login('too-short')).status, 503)
  env.Ownerkey = OWNER
  const r = await login(OWNER)
  assert.equal(r.status, 200)
  assert.equal((await call('/api/owner/metrics', {cookie: cookieOf(r)})).status, 200)
  assert.equal((await login('wrong-password-here')).status, 401)
  env.OWNER_KEY = OWNER + '-new'
  assert.equal((await call('/api/owner/metrics', {cookie: cookieOf(r)})).status, 401)
})

test('plain HTTP and www both go to the https site in one hop', async () => {
  for (const from of ['http://gokulan.uk', 'http://www.gokulan.uk', 'https://www.gokulan.uk']) {
    for (const path of ['/owner/?a=1', '/api/owner/login']) {
      const res = await worker.fetch(new Request(from + path), {})
      assert.equal(res.status, 301, from + path)
      assert.equal(res.headers.get('location'), 'https://gokulan.uk' + path)
    }
  }
})
