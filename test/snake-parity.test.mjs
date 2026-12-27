// Proves public/snake.py plays exactly like the C build (public/snake.wasm).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEEDS = 160;
const MAX_TICKS = 4000;
const PIXEL_SEEDS = 10;
const PIXEL_TICKS = 120;

const { instance } = await WebAssembly.instantiate(fs.readFileSync(path.join(root, 'public/snake.wasm')), {});
const c = instance.exports;

function rand(seed) {  // mulberry32, deterministic test randomness
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Play the C game, choosing random steers and keeping only those it accepts.
function playC(seed, rnd) {
  const turns = [];
  c.snake_reset(seed);
  const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
  let x = 50, y = 50, dir = 1, boost = 0, lastScore = 0, overTick = -1;
  const accept = (tick, d) => { if (c.snake_steer(d)) { turns.push(tick, d); dir = d; return true; } return false; };
  for (let tick = 0; tick < MAX_TICKS; tick++) {
    // Steer away from the wall (tracked by dead reckoning), otherwise wander now and then.
    const ax = x + DX[dir] * 50, ay = y + DY[dir] * 50;
    if (ax < 25 || ay < 25 || ax > 475 || ay > 475) {
      const opts = dir % 2 ? [0, 2] : [1, 3];
      const good = opts.filter((d) => { const bx = x + DX[d] * 50, by = y + DY[d] * 50; return bx > 25 && by > 25 && bx < 475 && by < 475; });
      const pool = good.length ? good : opts;
      accept(tick, pool[Math.floor(rnd() * pool.length)]);
    } else if (rnd() < 0.03) {
      accept(tick, Math.floor(rnd() * 4));
    }
    const steps = boost ? 2 : 1;
    if (boost) boost--;
    const alive = c.snake_tick();
    if (!alive) { overTick = tick; break; }
    // Turns apply one per tick from the queue; follow the real heading by replaying it.
    x += DX[dirNow()] * 5 * steps; y += DY[dirNow()] * 5 * steps;
    const sc = c.snake_score();
    if (sc - lastScore >= 50 && (sc - lastScore) % 10 === 0) boost = 50;  // power-up (food alone gives 10)
    lastScore = sc;
  }
  return { turns, overTick, score: c.snake_score() };
  function dirNow() { return dir; }
}

// Replay recorded turns in C (as the server does), optionally stopping to draw.
function replayC(seed, turns, drawAt, best) {
  c.snake_reset(seed);
  let next = 0, overTick = -1;
  for (let tick = 0; tick < MAX_TICKS; tick++) {
    if (tick === drawAt) break;
    while (next < turns.length && turns[next] === tick) {
      assert.equal(c.snake_steer(turns[next + 1]), 1, 'C refused its own recorded turn');
      next += 2;
    }
    if (!c.snake_tick()) { overTick = tick; break; }
  }
  const out = { score: c.snake_score(), overTick };
  if (drawAt !== undefined) {
    const ptr = c.snake_draw(best);
    out.pixels = Buffer.from(new Uint8Array(c.memory.buffer, ptr, 250000)).toString('hex');
  }
  return out;
}

const DRIVER = `
import sys, json
src = open(sys.argv[1]).read()
jobs = json.loads(sys.stdin.read())
res = []
for job in jobs:
    g = {}
    exec(src, g)
    g['reset'](job['seed'])
    turns = job['turns']
    nxt = 0
    over_tick = -1
    draw_at = job.get('drawAt')
    for tick in range(job['maxTicks']):
        if tick == draw_at:
            break
        while nxt < len(turns) and turns[nxt] == tick:
            if not g['steer'](turns[nxt + 1]):
                raise SystemExit('python refused turn')
            nxt += 2
        if not g['tick']():
            over_tick = tick
            break
    r = {'score': g['score'](), 'overTick': over_tick}
    if draw_at is not None:
        g['draw'](job['best'])
        r['pixels'] = bytes(g['FB']).hex()
    res.append(r)
sys.stdout.write(json.dumps(res))
`;

test('python port matches the C wasm on score, game-over tick and pixels', () => {
  const jobs = [], expected = [];
  for (let i = 0; i < SEEDS; i++) {
    const seed = i === 0 ? 0 : 1000 + i * 7919;
    const rnd = rand(seed + 12345);
    const run = playC(seed, rnd);
    jobs.push({ seed, turns: run.turns, maxTicks: MAX_TICKS });
    expected.push({ score: run.score, overTick: run.overTick });
  }
  const pixelSeeds = [];
  for (let i = 0; i < PIXEL_SEEDS; i++) {
    const k = i * 13 + 1;
    const { seed, turns } = jobs[k];
    const best = [0, 7, 120, 1234, 5, 90, 10, 560, 33, 9999][i];
    const e = replayC(seed, turns, PIXEL_TICKS, best);
    jobs.push({ seed, turns, maxTicks: MAX_TICKS, drawAt: PIXEL_TICKS, best });
    expected.push(e);
    pixelSeeds.push(seed);
  }

  const r = spawnSync('python3', ['-c', DRIVER, path.join(root, 'public/snake.py')], {
    input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 28,
  });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(r.stdout);
  assert.equal(got.length, jobs.length);

  let maxScore = 0, died = 0;
  for (let i = 0; i < SEEDS; i++) {
    assert.equal(got[i].score, expected[i].score, `score, seed ${jobs[i].seed}`);
    assert.equal(got[i].overTick, expected[i].overTick, `over tick, seed ${jobs[i].seed}`);
    maxScore = Math.max(maxScore, got[i].score);
    if (expected[i].overTick >= 0) died++;
  }
  for (let i = SEEDS; i < jobs.length; i++) {
    assert.equal(got[i].score, expected[i].score, `pixel run score, seed ${jobs[i].seed}`);
    assert.equal(got[i].overTick, expected[i].overTick, `pixel run over tick, seed ${jobs[i].seed}`);
    assert.ok(got[i].pixels === expected[i].pixels, `pixels differ, seed ${jobs[i].seed}`);
  }
  console.log(`seeds ${SEEDS}, ended ${died}, best score ${maxScore}, pixel checks ${PIXEL_SEEDS}`);
});
