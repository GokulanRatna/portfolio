import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MOON, circularSpeed, escapeSpeed, fate, apsides, trajectory } from "./orbit.js";
import { media, downloads, RELEASE_BASE, DOWNLOADS_LIVE } from "./media.js";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const page = readFileSync(here("./index.html"), "utf8");

test("the Moon's figures match what the page claims", () => {
  assert.equal(MOON.R, 200_000);
  assert.equal(MOON.g, 1.62);
  assert.match(page, /200 km/);
  assert.match(page, /1\.62/);
});

test("a circle just above the ground needs about 569 m/s", () => {
  assert.ok(Math.abs(circularSpeed() - 569.2) < 0.5, circularSpeed());
  assert.match(page, /569/);
});

test("escape is about 805 m/s, and √2 times circular", () => {
  assert.ok(Math.abs(escapeSpeed() - 805) < 1, escapeSpeed());
  assert.ok(Math.abs(escapeSpeed() - Math.SQRT2 * circularSpeed()) < 1e-6);
  assert.match(page, /805/);
});

test("below circular it lands, at or above it orbits, past escape it's gone", () => {
  assert.equal(fate(400), "land");
  assert.equal(fate(568), "land");
  assert.equal(fate(circularSpeed() + 1), "orbit");
  assert.equal(fate(700), "orbit");
  assert.equal(fate(escapeSpeed() + 1), "escape");
});

test("the apsides tell the same story as the fate", () => {
  assert.ok(apsides(500).periapsis < MOON.R);        // dips underground: lands
  assert.ok(apsides(700).periapsis >= MOON.R - 1);   // launch is the low point: clears it
  assert.ok(apsides(700).apoapsis > MOON.R);
  assert.equal(apsides(900).apoapsis, Infinity);     // escapes
});

test("the simulation agrees with the sums", () => {
  const low = trajectory(500, { dt: 2, maxSteps: 120_000 });
  assert.equal(low.outcome, "land");
  assert.ok(low.min <= MOON.R);

  const orb = trajectory(650, { dt: 2, maxSteps: 400_000, far: 8 });
  assert.notEqual(orb.outcome, "land");
  assert.ok(orb.min >= MOON.R - 50, `min ${orb.min}`);
  assert.ok(orb.max > MOON.R);

  const gone = trajectory(900, { dt: 2, maxSteps: 400_000, far: 8 });
  assert.equal(gone.outcome, "escape");
});

test("every download points at a real-looking release file", () => {
  assert.equal(typeof DOWNLOADS_LIVE, "boolean");
  assert.ok(RELEASE_BASE.startsWith(
    "https://github.com/GokulanRatna/farside/releases/latest/download/"));
  const files = downloads.map((d) => d.file);
  for (const want of ["Farside-Windows.zip", "Farside-Mac-M-series.zip",
                       "Farside-Mac-Intel.zip", "Farside-Android.apk"])
    assert.ok(files.includes(want), want);
  for (const d of downloads) {
    assert.ok(["windows", "mac", "android"].includes(d.os), d.os);
    assert.equal(new URL(RELEASE_BASE + d.file).protocol, "https:");
  }
  // Mac ships twice because the browser can't tell M-series from Intel.
  assert.equal(downloads.filter((d) => d.os === "mac").length, 2);
});

test("the picture manifest is complete and every file is on disk", () => {
  for (const [key, m] of Object.entries(media)) {
    assert.ok(m.w > 0 && m.h > 0, key);
    assert.ok(m.alt && m.alt.length > 3, key);
    assert.ok(existsSync(here("./img/" + m.file)), m.file);
  }
  for (const [, key] of page.matchAll(/data-media="([^"]+)"/g))
    assert.ok(media[key], key);
});

test("it says plainly that this is an unfinished open test", () => {
  assert.match(page, /isn't finished/);
  assert.match(page, /open test/);
});

test("story mode is only promised as coming, and the page keeps to the game", () => {
  assert.match(page, /Story mode, coming soon/);
  assert.doesNotMatch(page, /\bbook\b/i);
});

test("concept art is never described as a screenshot", () => {
  for (const m of Object.values(media))
    if (m.kind === "art") assert.doesNotMatch(m.alt, /screenshot/i);
});

test("the page carries no inline script or style, which the CSP forbids", () => {
  // The live CSP is default-src 'self' with no style-src, so inline style=""
  // attributes are blocked too, not only <style>/<script>/on*= handlers.
  assert.doesNotMatch(page, /<style|<script>|\son\w+=|\sstyle=/);
});
