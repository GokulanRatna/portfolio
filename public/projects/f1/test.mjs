import { test } from "node:test";
import assert from "node:assert/strict";
import { frame, at, subtitles, sentence, clock, rank, gap } from "./logic.js";

test("frame centres, scales the longest side to size and lifts height", () => {
  const f = frame([[0, 0, 10], [200, 100, 10], [100, 50, 20]], 100, 4);
  assert.deepEqual(f([0, 0, 10]), [-50, 0, 25]);
  assert.deepEqual(f([200, 100, 10]), [50, 0, -25]);
  assert.equal(f([100, 50, 20])[1], 10 * 0.5 * 4);
});

test("at interpolates and is null outside the data", () => {
  const p = [[0, 0, 0, 0], [10, 10, 20, 30]];
  assert.deepEqual(at(p, 5), [5, 10, 15]);
  assert.equal(at(p, -1), null);
  assert.deepEqual(at(p, 10), [10, 20, 30]);
  assert.deepEqual(at(p, 25), [10, 20, 30], "holds the last sample up to the flag");
  assert.equal(at(p, 41), null);
  assert.equal(at([], 0), null);
});

test("subtitles show recent messages, newest last, at most two", () => {
  const m = [{ t: 0, text: "A" }, { t: 10, text: "B" }, { t: 20, text: "C" }];
  assert.deepEqual(subtitles(m, 25, 50), ["B", "C"]);
  assert.deepEqual(subtitles(m, 75, 50), []);
});

test("sentence calms shouting but keeps codes and numbers", () => {
  assert.equal(sentence("YELLOW IN TRACK SECTOR 2"), "Yellow in track sector 2");
  assert.equal(sentence("DRS ENABLED"), "DRS enabled");
  assert.equal(sentence("CAR 63 (RUS) TIME 1:29.341 DELETED - TRACK LIMITS AT TURN 1 LAP 56 18:26:56"), "RUS: lap 56 time deleted, track limits at turn 1");
  assert.equal(sentence("BLACK AND WHITE FLAG FOR CAR 1 (NOR) - TRACK LIMITS"), "NOR: black and white flag, track limits");
  assert.equal(sentence("CAR 44 (HAM) OVERTOOK CAR 16 (LEC)"), "HAM overtook LEC");
  assert.equal(sentence("CHEQUERED FLAG"), "Chequered flag");
  assert.equal(sentence("FIA STEWARDS: TURN 1 INCIDENT INVOLVING CAR 55 (SAI) AND CAR 23 (ALB) UNDER INVESTIGATION - CAUSING A COLLISION (17:04:55)"), "Turn 1 incident involving SAI and ALB under investigation, causing a collision");
  assert.equal(sentence("WAVED BLUE FLAG FOR CAR 55 (SAI) TIMED AT 18:20:01"), "SAI: waved blue flag");
});

test("clock and rank", () => {
  assert.equal(clock(1234), "2:03");
  assert.deepEqual(rank([{ name: "b", w: 1 }, { name: "a", w: 1 }, { name: "c", w: 3 }], "w").map((r) => r.name), ["c", "a", "b"]);
});

test("lapped cars show laps down, not the source's gap", () => {
  assert.equal(gap("+11.733", 56, 58), "+2 laps");
  assert.equal(gap("+29.295", 57, 58), "+1 lap");
  assert.equal(gap("+2.974", 58, 58), "+2.974");
  assert.equal(gap("Retired", 36, 58), "Retired");
  assert.equal(gap(null, 0, 58), "");
});
