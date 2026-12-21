// Plan a trip: a porkchop plot of delta-v over departure date and flight time (computed by the Rust core with a
// Lambert solver), and the chosen transfer drawn to true scale between the planets.
import { DAY, stamp, fromMs } from "./time.js";
import { ALL, LY_AU, COURSE, probesOf, drawStars } from "./stars.js";

// Destinations, indexed the same way as the Rust core: 0-7 planets, 8-10 dwarf planets and asteroids, 11-19 moons.
export const PLANETS = ["Mercury", "Venus", "Earth", "Mars", "Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Ceres", "Vesta",
  "the Moon", "Phobos", "Io", "Europa", "Ganymede", "Callisto", "Titan", "Enceladus", "Triton"];
// Each moon's planet, and the moon's orbit radius in km (JPL satellite parameters).
const PARENT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2, 3, 4, 4, 4, 4, 5, 5, 7];
const MOON_KM = { 11: 384400, 12: 9376, 13: 421800, 14: 671100, 15: 1070400, 16: 1882700, 17: 1221900, 18: 238040, 19: 354759 };
const GM = [22031.87, 324858.59, 398600.44, 42828.37, 126686531.9, 37931206.2, 5793951.3, 6835100];   // km³/s²
const TINY = new Set([12]);   // Phobos: 11 km across, nothing can orbit it 100+ km up
const cap = (t) => t[0].toUpperCase() + t.slice(1);
const RADIUS_KM = [2440.5, 6051.8, 6378.1, 3396.2, 71492, 60268, 25559, 24764];
const A0 = [0.387, 0.723, 1, 1.524, 5.203, 9.537, 19.19, 30.07, 39.59, 2.766, 2.361];   // semi-major axes, AU
const A = PARENT.map((p) => A0[p]);                                                     // moons: their planet's
const G0 = 9.80665, C = 299792458;
// Engines, from flying hardware to theory. `isp` in seconds; `torch` engines can also burn the whole way.
export const ENGINES = [
  { name: "Hydrogen-oxygen rocket", short: "a hydrogen-oxygen rocket", isp: 450, note: "Flies today: upper stages like the RL10." },
  { name: "Nuclear thermal", short: "a nuclear thermal rocket", isp: 850, note: "Tested on the ground in the 1960s (NERVA, about 840 s), never flown." },
  { name: "Ion drive", short: "an ion drive", isp: 3100, note: "Flies today: Dawn used about 3,100 s to visit Vesta and Ceres." },
  { name: "Fusion drive (theoretical)", short: "a fusion drive", isp: 10_000_000 / G0, torch: 0.01,
    note: "Nobody has built one. Project Daedalus, a 1970s starship study, assumed fusion exhaust at about 10,000 km/s: 3% of light speed." },
  { name: "Antimatter drive (theoretical)", short: "an antimatter drive", isp: 0.3 * C / G0, torch: 1,
    note: "Theoretical: matter meeting antimatter makes particles that magnets could aim out the back at about a third of light speed. Making the fuel is the unsolved part." },
];
const N_DEP = 120, N_TOF = 90, PATH = 160;

/** Hohmann flight time and synodic period in days: they set sensible chart axes for any pair. */
export function axes(from, to) {
  // A moon of the planet you leave: a few days' coast, and launch dates barely matter.
  if (PARENT[to] === from) return { tofMin: 1, tofMax: 12, span: 60 };
  const hohmann = 0.5 * 365.25 * ((A[from] + A[to]) / 2) ** 1.5;
  const synodic = 365.25 / Math.abs(1 / A[from] ** 1.5 - 1 / A[to] ** 1.5);
  return { tofMin: Math.max(20, 0.45 * hohmann), tofMax: 1.6 * hohmann, span: Math.min(Math.max(2 * synodic, 500), 3650) };
}

// How much heavier than it ends a ship may start (90% fuel): about the most one stage can be built for.
export const MAX_RATIO = 10;
/** Fastest a ship can go and still brake: half of the rocket equation's budget, (v_e/c)·ln(ratio)/2, as v/c. */
export const topSpeed = (eng) => Math.tanh(0.5 * Math.min(eng.isp * G0, C) / C * Math.log(MAX_RATIO));
const kms = (v) => Math.round(v / 1000).toLocaleString("en-GB");
/** One line comparing what limits each theoretical drive: exhaust speed, then top speed. */
export const limits = (eng) =>
  `${eng.name.replace(" (theoretical)", "")}: exhaust leaves at ${kms(Math.min(eng.isp * G0, C))} km/s (${(Math.min(eng.isp * G0, C) / C * 100).toFixed(1)}% of light speed), ` +
  `so with ${(1 - 1 / MAX_RATIO) * 100}% of the ship as fuel it can't go faster than ${(topSpeed(eng) * 100).toFixed(1)}% of light speed and still stop.`;
/** Plain words for a mass ratio (starting mass / final mass) from the rocket equation. */
export function fuel(ratio) {
  if (!Number.isFinite(ratio) || ratio > 1e6) return "the ship would have to start more than a million times heavier than it ends: impossible in practice";
  if (ratio > 20) return `the ship would have to start ${Math.round(ratio).toLocaleString("en-GB")} times heavier than it ends`;
  const pct = (1 - 1 / ratio) * 100;
  return `${pct < 1 ? pct.toFixed(2) : Math.round(pct)}% of the ship's starting mass would be propellant`;
}
// What steady acceleration feels like (sustained, sitting or lying down), and the ceilings for people and probes.
const FEEL = [
  [0.005, "Not felt at all."],
  [0.05, "Barely felt: a pen would drift slowly to the floor."],
  [0.25, "Weak, a bit like the Moon (0.17 g)."],
  [0.6, "Light, a bit like Mars (0.38 g)."],
  [1.3, "About like standing on Earth (1 g): people could live with this for the whole trip."],
  [2, "Heavy. Fine for hours; nobody knows what weeks of it does to a body."],
  [3.2, "Hard to lift your arms. Tolerable for hours lying down, not for days. The most a Space Shuttle crew felt (about 3 g), and only for minutes."],
  [10, "Fighter-pilot territory: seconds, in a pressure suit. No one survives this for days."],
  [100, "Only machines. Hardened electronics take this easily."],
  [Infinity, "Only machines: about what a gun-launched shell's electronics are built for."],
];
const LIMIT = { crew: 3, probe: 1000 };
/**
 * Most a drive can push, m/s². Jet power is P = ½·ṁ·ve² and thrust F = ṁ·ve, so a = F/m = 2·α/ve, where α is the ship's
 * jet power per kilogram (W/kg) and ve the exhaust speed: faster exhaust means less push for the same power.
 */
export const aMax = (eng, mwPerKg) => 2 * mwPerKg * 1e6 / Math.min(eng.isp * G0, C);
/** Top of the g slider: the lower of what the rider can take and what the engine's power allows (hardware engines: the rider). */
export const topG = (rider, eng, mwPerKg) => Math.min(LIMIT[rider], eng.torch ? aMax(eng, mwPerKg) / G0 : Infinity);
const bottomG = (top) => Math.min(0.001, top / 1000);
/** Slider position 0..1000 to g on a log scale from 0.001 g (or top/1000 if the top is lower) up to `top`. */
export const gOf = (pos, top) => bottomG(top) * (top / bottomG(top)) ** (pos / 1000);
const posOf = (g, top) => Math.round(1000 * Math.log(g / bottomG(top)) / Math.log(top / bottomG(top)));
export const feel = (g) => FEEL.find(([x]) => g < x)[1];
export const showG = (g) => (g < 0.1 ? g.toPrecision(1) : g < 10 ? g.toFixed(g < 1 ? 2 : 1) : Math.round(g)).toString();
const share = (ratio) => `${Math.round((1 - 1 / ratio) * 100)}%`;
const ratioFor = (dvKm, isp) => Math.exp(dvKm * 1000 / Math.min(isp * G0, C));

export function planner(core, els) {
  const w = core.exports;
  const grid = w.alloc(N_DEP * N_TOF), path = w.alloc(PATH * 3), out = w.alloc(8), pos = w.alloc(3);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let s = { from: 2, to: 3, start: Math.floor(fromMs(Date.now()) / DAY), h1: 300, h2: 300, engine: 0, rider: "crew", power: 1, g: 1, zoom: 0, arc: null, probes: [], shown: [], pick: null, values: null, ax: null };
  // The g slider redraws the readout live while dragging; the chart doesn't depend on it.
  const gauge = () => {
    s.g = gOf(+els.form.elements.g.value, topG(s.rider, ENGINES[s.engine], s.power));
    els.form.querySelector("#g-out").textContent = `${showG(s.g)} g`;
    els.form.querySelector("#g-feel").textContent = feel(s.g);
    els.form.elements.g.setAttribute("aria-valuetext", `${showG(s.g)} g. ${feel(s.g)}`);
  };
  els.form.elements.g.addEventListener("input", () => { gauge(); describe(); });
  gauge();
  const torchOut = w.alloc(9), ionOut = w.alloc(5), starOut = w.alloc(6);
  // What's drawn in the orbit canvas: `view.R` is how many AU fit from the middle to the edge. It and the zoom out to the
  // stars (s.zoom, 0 = the planets, 1 = 100 light years) are tweened rather than jumped.
  const view = { R: null };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  let raf = 0;
  function tween(get, set, goal, ms, done) {
    cancelAnimationFrame(raf);
    const a = get();
    if (reduced() || a === goal) { set(goal); done?.(); return; }
    const t0 = performance.now();
    const step = (now) => {
      const p = Math.min((now - t0) / ms, 1);
      set(a + (goal - a) * ease(p));
      if (p < 1) raf = requestAnimationFrame(step); else done?.();
    };
    raf = requestAnimationFrame(step);
  }
  const renderOrbit = (progress = null) => { if (s.zoom > 0 || s.to >= 100) drawZoom(s.zoom); else drawOrbit(progress); };
  const ION = 2;

  function compute() {
    if (s.to >= 100) { draw(); return; }
    const target = Math.max(A[s.from], A[s.to]) * 1.12;
    if (view.R === null || s.zoom > 0 || view.R === target) view.R = target;
    else tween(() => view.R, (v) => { view.R = v; renderOrbit(); }, target, 600);
    s.ax = axes(s.from, s.to);
    w.porkchop(s.from, s.to, s.start, s.ax.span, N_DEP, s.ax.tofMin, s.ax.tofMax, N_TOF, s.h1, s.h2, grid);
    s.values = new Float32Array(w.memory.buffer, grid, N_DEP * N_TOF).slice();
    let best = 0;
    s.values.forEach((v, i) => { if (Number.isFinite(v) && !(v >= s.values[best])) best = i; });
    s.pick = { i: best % N_DEP, j: Math.floor(best / N_DEP) };
    draw();
  }

  const depOf = (i) => s.start + i / (N_DEP - 1) * s.ax.span;
  const tofOf = (j) => s.ax.tofMin + j / (N_TOF - 1) * (s.ax.tofMax - s.ax.tofMin);

  function drawChart() {
    const c = els.chart, g = c.getContext("2d"), dpr = Math.min(devicePixelRatio, 2);
    const W = c.clientWidth, H = c.clientHeight; c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const L = 54, B = 34, cw = (W - L - 8) / N_DEP, ch = (H - B - 8) / N_TOF;
    const finite = s.values.filter(Number.isFinite), lo = Math.min(...finite), hi = Math.min(lo * 3, Math.max(...finite));
    const pink = css("--pink"), board = css("--board"), ink = css("--ink");
    for (let j = 0; j < N_TOF; j++) for (let i = 0; i < N_DEP; i++) {
      const v = s.values[j * N_DEP + i];
      // Cheap is hot pink, expensive fades to the board, in 0.5 km/s steps so the bands read as contours.
      const band = Number.isFinite(v) ? Math.floor((v - lo) / 0.5) : Infinity, top = Math.ceil((hi - lo) / 0.5);
      g.fillStyle = band >= top ? board : pink; g.globalAlpha = band >= top ? 1 : (1 - band / top) ** 1.4;
      g.fillRect(L + i * cw, 8 + (N_TOF - 1 - j) * ch, cw + 0.5, ch + 0.5);
    }
    g.globalAlpha = 1;
    g.font = "500 12px Archivo"; g.fontStretch = "condensed"; g.fillStyle = ink; g.textBaseline = "top";
    g.textAlign = "center";
    for (let k = 0; k <= 3; k++) { const i = Math.round((0.1 + k * 0.8 / 3) * (N_DEP - 1)); g.fillText(stamp(depOf(i) * DAY).date.slice(0, 8), L + (i + 0.5) * cw, H - B + 8); }
    g.textAlign = "left";
    g.textBaseline = "middle"; g.textAlign = "right";
    for (let k = 0; k <= 3; k++) { const j = Math.round(k / 3 * (N_TOF - 1)); g.fillText(`${Math.round(tofOf(j))} d`, L - 6, 8 + (N_TOF - 1 - j) * ch + ch / 2); }
    g.textAlign = "left";
    // The chosen cell.
    const { i, j } = s.pick, x = L + (i + 0.5) * cw, y = 8 + (N_TOF - 1 - j + 0.5) * ch;
    g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 7, 0, 2 * Math.PI); g.stroke();
    g.beginPath(); g.moveTo(x - 14, y); g.lineTo(x - 7, y); g.moveTo(x + 7, y); g.lineTo(x + 14, y); g.moveTo(x, y - 14); g.lineTo(x, y - 7); g.moveTo(x, y + 7); g.lineTo(x, y + 14); g.stroke();
    s.chartBox = { L, B, cw, ch };
  }

  function drawOrbit(progress = null) {
    const c = els.orbit, g = c.getContext("2d"), dpr = Math.min(devicePixelRatio, 2);
    const W = c.clientWidth, H = c.clientHeight; c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const dep = depOf(s.pick.i), tof = tofOf(s.pick.j), ink = css("--ink"), pink = css("--pink");
    const R = view.R, k = (Math.min(W, H) / 2 - 10) / R, cx = W / 2, cy = H / 2;
    const P = (x, y) => [cx + x * k, cy - y * k];
    const where = (p, day) => { w.planet(p, day, 0, pos); return Array.from(new Float32Array(w.memory.buffer, pos, 3)); };
    g.fillStyle = ink; g.beginPath(); g.arc(cx, cy, 5, 0, 2 * Math.PI); g.fill();
    // Every planet's orbit inside the frame, traced from the ephemeris over one of its years.
    g.lineWidth = 1; g.font = "500 13px Archivo"; g.fontStretch = "condensed"; g.textBaseline = "middle";
    if (PARENT[s.to] === s.from) { drawLocal(g, W, H, ink, pink); return; }
    for (let p = 0; p <= 10; p++) {
      if (A[p] > R || (p > 7 && p !== PARENT[s.to])) continue;   // dwarf planets only when they're the destination
      const year = 365.25 * A[p] ** 1.5;
      g.strokeStyle = ink; g.globalAlpha = p === s.from || p === PARENT[s.to] ? 0.6 : 0.2; g.beginPath();
      for (let n = 0; n <= 180; n++) { const [x, y] = where(p, dep + n / 180 * year); const [px, py] = P(x, y); n ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke(); g.globalAlpha = 1;
    }
    // The transfer arc, and where both planets are at departure and arrival.
    w.transfer_path(s.from, s.to, dep, tof, PATH, path);
    const pts = new Float32Array(w.memory.buffer, path, PATH * 3);
    const ion = ionTrip();
    if (ion) {
      // Ion: a slow spiral from one orbit to the other, turning as fast as the orbits it passes through.
      // Only the part spent between the planets turns around the Sun (time shared roughly by delta-v).
      const sunDays = ion[3] * ion[1] / (ion[0] + ion[1] + ion[2]);
      const [x0, y0] = where(s.from, dep), r0 = Math.hypot(x0, y0), a0 = Math.atan2(y0, x0), r1 = A[s.to];
      let th = a0; g.strokeStyle = pink; g.lineWidth = 3; g.beginPath();
      for (let n = 0; n <= 600; n++) {
        const f = n / 600, r = r0 + (r1 - r0) * f, [px, py] = P(r * Math.cos(th), r * Math.sin(th));
        n ? g.lineTo(px, py) : g.moveTo(px, py);
        th += 2 * Math.PI * (sunDays / 600) / (365.25 * r ** 1.5);
      }
      g.stroke(); g.globalAlpha = 0.25;
    }
    g.strokeStyle = pink; g.lineWidth = 3; g.beginPath();
    for (let n = 0; n < PATH; n++) { const [px, py] = P(pts[n * 3], pts[n * 3 + 1]); n ? g.lineTo(px, py) : g.moveTo(px, py); }
    g.stroke();
    const mark = (p, day, label, filled) => {
      const [x, y] = where(p, day), [px, py] = P(x, y);
      g.beginPath(); g.arc(px, py, 6, 0, 2 * Math.PI); g.fillStyle = filled ? ink : css("--board"); g.fill(); g.strokeStyle = ink; g.lineWidth = 2; g.stroke();
      const wd = g.measureText(label).width;   // flip long labels to the left rather than off the edge
      g.fillStyle = ink; g.fillText(label, px + 10 + wd > W - 4 ? px - 10 - wd : px + 10, py);
    };
    g.globalAlpha = 1;
    mark(s.from, dep, `${PLANETS[s.from]} at launch`, true);
    mark(s.to, dep + tof, `${cap(PLANETS[s.to])}${PARENT[s.to] !== s.to ? ` (at ${PLANETS[PARENT[s.to]]})` : ""} on arrival`, true);
    if (progress !== null) {
      const n = Math.min(PATH - 1, Math.floor(progress * (PATH - 1)));
      mark(s.to, dep + progress * tof, "", false);
      const [px, py] = P(pts[n * 3], pts[n * 3 + 1]);
      g.fillStyle = pink; g.strokeStyle = ink; g.lineWidth = 2; g.beginPath(); g.arc(px, py, 7, 0, 2 * Math.PI); g.fill(); g.stroke();
    }
  }

  /** The chosen transfer path as sun-centred AU points, or null when there isn't one to draw. */
  function arcOf() {
    if (PARENT[s.to] === s.from) return null;
    w.transfer_path(s.from, s.to, depOf(s.pick.i), tofOf(s.pick.j), PATH, path);
    return new Float32Array(w.memory.buffer, path, PATH * 3).slice();
  }

  /**
   * The orbit canvas as it zooms out to the stars. One radial scale, r = ln(1 + au/c): nearly linear at zoom 0 (the planet
   * view) and logarithmic at zoom 1, with the rim going from `view.R` AU to 100 light years. The Solar System shrinks to a dot.
   */
  function drawZoom(t) {
    const c = els.orbit, g = c.getContext("2d"), dpr = Math.min(devicePixelRatio, 2);
    const W = c.clientWidth, H = c.clientHeight; c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    const ink = css("--ink"), pink = css("--pink"), cx = W / 2, cy = H / 2, half = Math.min(W, H) / 2;
    const E0 = view.R, E = E0 * (100 * LY_AU / E0) ** t, cc = 1000 * E0 * (300 / (1000 * E0)) ** t;
    const rim = half - 10 - 24 * t, rad = (au) => rim * Math.log1p(au / cc) / Math.log1p(E / cc);
    g.font = "500 13px Archivo"; g.fontStretch = "condensed"; g.textBaseline = "middle";
    g.strokeStyle = ink; g.lineWidth = 1;
    for (let p = 0; p <= 7; p++) {
      g.globalAlpha = p === s.from ? 0.6 : 0.2; g.beginPath(); g.arc(cx, cy, rad(A[p]), 0, 2 * Math.PI); g.stroke();
    }
    if (s.arc && t < 0.5) {   // last planet trip, carried along into the dot
      g.globalAlpha = 1 - 2 * t; g.strokeStyle = pink; g.lineWidth = 3; g.beginPath();
      for (let n = 0; n < PATH; n++) {
        const x = s.arc[n * 3], y = s.arc[n * 3 + 1], r = rad(Math.hypot(x, y)) / (Math.hypot(x, y) || 1);
        n ? g.lineTo(cx + x * r, cy - y * r) : g.moveTo(cx + x * r, cy - y * r);
      }
      g.stroke();
    }
    g.globalAlpha = 1; g.fillStyle = ink; g.beginPath(); g.arc(cx, cy, 5 - 2 * t, 0, 2 * Math.PI); g.fill();
    const a = Math.min(Math.max((t - 0.35) / 0.65, 0), 1);
    s.shown = a > 0 && s.to >= 100 ? drawStars(g, { W, H, cx, cy, R: rim, rad, alpha: a, picked: ALL[s.to - 100], probes: s.probes, ink, pink }) : [];
    g.globalAlpha = 1;
  }

  /** A trip to the origin planet's own moon, drawn around the planet: parking orbit, coast ellipse, moon's orbit. */
  function drawLocal(g, W, H, ink, pink) {
    const rm = MOON_KM[s.to], r1 = RADIUS_KM[s.from] + s.h1, k = (Math.min(W, H) / 2 - 24) / rm, cx = W / 2, cy = H / 2;
    g.strokeStyle = ink; g.globalAlpha = 0.6; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, rm * k, 0, 2 * Math.PI); g.stroke(); g.globalAlpha = 1;
    g.fillStyle = ink; g.beginPath(); g.arc(cx, cy, Math.max(3, RADIUS_KM[s.from] * k), 0, 2 * Math.PI); g.fill();
    // Half an ellipse from the parking orbit (periapsis, right) to the moon's orbit (apoapsis, left).
    const a = (r1 + rm) / 2, e = (rm - r1) / (rm + r1);
    g.strokeStyle = pink; g.lineWidth = 3; g.beginPath();
    for (let n = 0; n <= 120; n++) { const f = Math.PI * n / 120, r = a * (1 - e * e) / (1 + e * Math.cos(f)); const [x, y] = [cx + r * Math.cos(f) * k, cy - r * Math.sin(f) * k]; n ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    g.fillStyle = ink; g.beginPath(); g.arc(cx - rm * k, cy, 6, 0, 2 * Math.PI); g.fill();
    g.fillText(`${cap(PLANETS[s.to])} on arrival`, cx - rm * k + 10, cy + 16);
    g.fillText(`${PLANETS[s.from]}`, cx + 8, cy - 12);
  }

  function describe() {
    if (s.to >= 100) { starSays(); return; }
    const dep = depOf(s.pick.i), local = PARENT[s.to] === s.from;
    // To your own planet's moon the coast is half a Hohmann ellipse, whatever square was picked.
    const tof = local ? Math.PI * Math.sqrt(((RADIUS_KM[s.from] + s.h1 + MOON_KM[s.to]) / 2) ** 3 / GM[s.from]) / 86400 : tofOf(s.pick.j);
    const ok = w.transfer(s.from, s.to, dep, tof, s.h1, s.h2, out);
    if (!ok) { els.says.textContent = "No transfer found for that date and flight time. Pick a pinker spot."; return; }
    const [dv1, dv2, vinf1, vinf2] = new Float32Array(w.memory.buffer, out, 4);
    const total = dv1 + dv2, fly = s.h2 < 0, eng = ENGINES[s.engine];
    const f = (v) => v.toFixed(2);
    els.says.replaceChildren(
      Object.assign(document.createElement("p"), { className: "big", textContent: `${f(total)} km/s` }),
      Object.assign(document.createElement("p"), { textContent: `Leave ${PLANETS[s.from]} ${stamp(dep * DAY).date}, ${fly ? "fly past" : "arrive at"} ${PLANETS[s.to]} ${stamp((dep + tof) * DAY).date}: ${tof < 20 ? `${tof.toFixed(1)} days` : `${Math.round(tof)} days`}.` }),
      Object.assign(document.createElement("p"), { textContent:
        (local ? `${f(dv1)} km/s to leave a ${s.h1} km parking orbit on a long ellipse out to ${PLANETS[s.to]}'s orbit (you never leave ${PLANETS[s.from]}'s pull). `
               : `${f(dv1)} km/s to leave a ${s.h1} km parking orbit (${f(vinf1)} km/s left over once free of ${PLANETS[s.from]}). `) +
        (fly ? `You'd pass ${PLANETS[s.to]} at ${f(vinf2)} km/s.`
             : TINY.has(s.to) ? `${f(dv2)} km/s to match ${PLANETS[s.to]}'s speed. It's too small to orbit at that height, so this is about what landing costs.`
             : `${f(dv2)} km/s to brake into a ${s.h2} km orbit at ${PLANETS[s.to]}.`) +
        (PARENT[s.to] !== s.to && !local ? ` That includes falling into ${PLANETS[PARENT[s.to]]}'s gravity to reach the moon; real missions use other moons' gravity to save some of it.` : "") }),
      ...(s.engine === ION ? ionSays(total) : [Object.assign(document.createElement("p"), { textContent: `With ${eng.short} (Isp ${Math.round(eng.isp).toLocaleString("en-GB")} s), ${fuel(ratioFor(total, eng.isp))}. ${eng.note}` })]),
      ...torch(dep),
    );
  }

  /** For drives that can keep pushing: accelerate to halfway, flip, slow down (computed in Rust, relativity included). */
  /** Ion trip from the form: [spiral out, cruise, spiral in, days, mass ratio], or null. */
  function ionTrip() {
    if (s.engine !== ION || !w.ion) return null;
    const ok = w.ion(s.from, s.to, s.thrown ? -1 : s.h1, s.h2, s.push, ENGINES[ION].isp, ionOut);
    return ok ? [...new Float32Array(w.memory.buffer, ionOut, 5)] : null;
  }

  function ionSays(total) {
    const t = ionTrip(), eng = ENGINES[ION];
    if (!t) return [];
    const [out, cruise, inn, days, ratio] = t, dv = out + cruise + inn;
    const yrs = days > 730 ? `${(days / 365.25).toFixed(1)} years` : `${Math.round(days)} days`;
    const head = Object.assign(document.createElement("h3"), { textContent: `With an ion drive: ${yrs}, ${dv.toFixed(1)} km/s` });
    const parts = [out && `${out.toFixed(1)} km/s spiralling out from ${PLANETS[s.from]}`, `${cruise.toFixed(1)} km/s spiralling between the orbits`,
      inn && `${inn.toFixed(1)} km/s spiralling down to orbit ${PLANETS[s.to]}`].filter(Boolean);
    const body = Object.assign(document.createElement("p"), { textContent:
      `An ion engine pushes about as hard as a sheet of paper resting on your hand, so it never makes quick burns: it thrusts for ${yrs}, ` +
      `spiralling outward. That wastes speed, so it needs ${dv.toFixed(1)} km/s (${parts.join(", ")}) against ${total.toFixed(2)} km/s for the two quick burns above. ` +
      `But its exhaust is about seven times faster than a chemical rocket's, so ${share(ratio)} of the probe is xenon, ` +
      `against ${share(ratioFor(total, ENGINES[0].isp))} propellant for a hydrogen-oxygen rocket making the two burns` +
      `${s.thrown ? " (neither counts the rocket that throws it free of " + PLANETS[s.from] + ")" : ""}.` });
    const note = Object.assign(document.createElement("p"), { textContent:
      "The spiral uses Edelbaum's formula for slow thrust between circular orbits. It ignores waiting to meet the planet and gravity assists, so real missions plan around both." });
    return [head, body, note];
  }

  /** Which limit tops the g slider, in plain words. */
  function limitSays(eng) {
    const a = aMax(eng, s.power) / G0, ve = Math.min(eng.isp * G0, C);
    if (eng.torch && a < LIMIT[s.rider])
      return `The limit here is power: at ${s.power} MW per kilogram, exhaust leaving at ${kms(ve)} km/s can push at most ${showG(a)} g (push = 2 × power per kg ÷ exhaust speed). Faster exhaust saves fuel but gives less push per watt.`;
    return s.rider === "crew"
      ? `The limit here is the crew: we cap crewed trips at 3 g (our assumption, not a medical limit), because of how long a body would have to take it. Switch to a probe to see what a machine could do.`
      : "The limit here is the probe: we cap it at 1,000 g (our assumption, about what hardened electronics survive).";
  }

  /** The readout for a star: the star-trip table for the two theoretical drives, or why other engines can't do it. */
  function starSays() {
    const st = ALL[s.to - 100], eng = ENGINES[s.engine], el = (tag, text, className) => Object.assign(document.createElement(tag), { textContent: text, className: className ?? "" });
    const yrs = (d) => (d < 730 ? `${Math.round(d)} days` : `${(d / 365.25).toLocaleString("en-GB", { maximumFractionDigits: d > 3650 ? 0 : 1 })} years`);
    const v1 = s.probes.find((p) => p.name === "Voyager 1");
    const voyDays = v1 && st.ly * LY_AU / (v1.kms / 149597870.7 * 86400);
    const voy = v1 ? `Voyager 1, our fastest probe leaving the Solar System at ${v1.kms.toFixed(1)} km/s, would take ${yrs(voyDays)} to coast there, with no way to stop.` : "";
    const leaving = s.probes.length ? [el("h3", "Leaving now"), Object.assign(document.createElement("ul"), { className: "leaving" })] : [];
    if (leaving[1]) leaving[1].append(...s.probes.map((p) => el("li", `${p.name}: ${p.au.toFixed(0)} AU out, moving at ${p.kms.toFixed(1)} km/s. It ${COURSE[p.name]}.`)));
    if (!eng.torch || !w.torch_distance) {
      const ve = Math.min(eng.isp * G0, C);
      els.says.replaceChildren(
        el("p", v1 ? yrs(voyDays) : "No way to stop", "big"),
        el("p", `To ${st.name}, ${st.ly} light years away, ${eng.short} can't brake at the other end in human time. Its exhaust leaves at ${kms(ve)} km/s, ${(ve / C * 100).toPrecision(2)}% of light speed, so even a ship that is nearly all fuel could only ever reach a tiny fraction of it.`),
        ...(voy ? [el("p", voy)] : []),
        el("p", "Pick a fusion drive or an antimatter drive above to see the fastest trips."),
        ...leaving);
      return;
    }
    const gee = s.g;
    const trip = (e, ge) => (w.torch_distance(st.ly * LY_AU, ge * G0, e.isp, MAX_RATIO, starOut) ? [...new Float32Array(w.memory.buffer, starOut, 6)] : null);
    const mine = trip(eng, gee);
    if (!mine) { els.says.replaceChildren(el("p", "Out of reach", "big"), el("p", limitSays(eng)), ...leaving); return; }
    const [days, shipDays, , , ratio, peak] = mine, coasts = Math.abs(peak - topSpeed(eng)) < 1e-4;
    // Both theoretical drives side by side: the gap is the point. Each is held to its own push limit.
    const table = Object.assign(document.createElement("ul"), { className: "versus" });
    table.append(...ENGINES.filter((e) => e.torch).map((e) => {
      const ge = Math.min(gee, topG(s.rider, e, s.power)), t = trip(e, ge);
      return el("li", `${e.name.replace(" (theoretical)", "")}${ge < gee ? ` (at its own limit, ${showG(ge)} g)` : ""}: ${t ? `${yrs(t[0])} on Earth, ${yrs(t[1])} aboard, top speed ${(t[5] * 100).toFixed(1)}% of light speed` : "out of reach"}`, e === eng ? "mine" : "");
    }));
    els.says.replaceChildren(
      el("p", yrs(days), "big"),
      el("p", `To ${st.name}, ${st.ly} light years away, with ${eng.short} pushing at ${showG(gee)} g. ` +
        (coasts ? `It reaches ${(peak * 100).toFixed(1)}% of light speed, the fastest its fuel allows if it still wants to stop, then coasts most of the way. `
                : `It speeds up to halfway, peaking at ${(peak * 100).toFixed(1)}% of light speed, then brakes. `) +
        `Aboard, ${yrs(shipDays)} pass. To do it, ${fuel(ratio)}.`),
      table,
      el("p", limits(eng)),
      ...(voy ? [el("p", voy)] : []),
      el("p", limitSays(eng)),
      ...leaving);
  }

  function torch(dep) {
    const eng = ENGINES[s.engine];
    if (!eng.torch || !w.torch) return [];
    const g = s.g;
    if (!w.torch(s.from, s.to, dep, g * G0, eng.isp, MAX_RATIO, torchOut)) return [];
    const [days, shipDays, au, dv, ratio, peak, straight, need, detour] = new Float32Array(w.memory.buffer, torchOut, 9);
    const when = (d) => (d < 2 ? `${Math.round(d * 24)} hours` : d > 730 ? `${(d / 365.25).toFixed(1)} years` : `${Math.round(d)} days`);
    // The lowest push at which this trip flies straight (the threshold moves with the trip, so search for it).
    const goesStraight = (gg) => w.torch(s.from, s.to, dep, gg * G0, eng.isp, MAX_RATIO, torchOut) && new Float32Array(w.memory.buffer, torchOut, 9)[6] === 1;
    let lo = -5, hi = 1;
    for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if (goesStraight(10 ** mid)) hi = mid; else lo = mid; }
    const needG = 10 ** hi;
    w.torch(s.from, s.to, dep, g * G0, eng.isp, MAX_RATIO, torchOut);   // restore this trip's numbers for later reads
    const head = Object.assign(document.createElement("h3"), { textContent: straight ? `Or go straight there at ${showG(g)} g` : `Or burn the whole way at ${showG(g)} g` });
    const coasts = Math.abs(peak - topSpeed(eng)) < 1e-4;
    const speed = peak < 0.01 ? `${Math.round(peak * C / 1000).toLocaleString("en-GB")} km/s` : `${(peak * 100).toFixed(1)}% of light speed`;
    // Below the push that beats the Sun, the path curves: say so instead of pretending it's a straight line.
    const sun = Object.assign(document.createElement("p"), { className: "sun", textContent: straight
      ? `Fast enough to ignore the Sun: from about ${showG(needG)} g this trip can push at least ten times harder than the Sun pulls and outrun the planets' own orbital speeds, so it flies a straight line to where ${PLANETS[s.to]} will be, then matches its speed.${detour ? ` The straight line would pass too close to the Sun (nothing here goes nearer than 0.3 AU, about Mercury's closest), so it flies two legs round it, braking at the corner.` : ""}`
      : `Too gentle to ignore the Sun: it would need about ${showG(needG)} g to go straight. Below that the Sun bends the path, so it curves out like an ion probe and takes about ${when(days)}, at least as long as the straight line would, and needs ${Math.round(dv).toLocaleString("en-GB")} km/s of delta-v, so ${fuel(ratio)}.` });
    if (!straight) {
      const other = ENGINES.find((e) => e.torch && e !== eng);
      return [head, sun, Object.assign(document.createElement("p"), { textContent: `${limits(eng)} (${other.name.replace(" (theoretical)", "")} curves the same way at this push; only its fuel differs.)` }), Object.assign(document.createElement("p"), { textContent: limitSays(eng) })];
    }
    const body = Object.assign(document.createElement("p"), { textContent:
      (coasts ? `Speed up until the fuel allows no more (${speed}), coast, then brake: ${when(days)} to cover ${au.toFixed(2)} AU`
              : `Speed up to halfway, flip, slow down: ${when(days)} to cover ${au.toFixed(2)} AU, peaking at ${speed}`) +
      `${days - shipDays > 1 / 24 ? `, and the ship's clocks run ${when(days - shipDays)} slow` : ""}. That's ${Math.round(dv).toLocaleString("en-GB")} km/s of delta-v, so ${fuel(ratio)}.` });
    // The same trip with the other theoretical drive, so the difference between them is visible.
    const other = ENGINES.find((e) => e.torch && e !== eng);
    const gOther = Math.min(g, topG(s.rider, other, s.power));
    const alt = w.torch(s.from, s.to, dep, gOther * G0, other.isp, MAX_RATIO, torchOut) ? new Float32Array(w.memory.buffer, torchOut, 9)[0] : NaN;
    const versus = Object.assign(document.createElement("p"), { textContent:
      `${limits(eng)} With ${other.short} ${gOther < g ? `at its own limit of ${showG(gOther)} g` : "at the same push"}: ${Number.isFinite(alt) ? when(alt) : "out of reach"}.` });
    const limit = Object.assign(document.createElement("p"), { textContent: limitSays(eng) });
    return [head, sun, body, versus, limit];
  }

  function draw() {
    // Launch date doesn't matter for a trip to your own planet's moon or a star, so the chart would be blank: hide it.
    const star = s.to >= 100, local = !star && PARENT[s.to] === s.from;
    els.chart.closest("figure").hidden = star || local;
    els.orbit.closest(".trip-grid").classList.toggle("solo", star || local);
    els.fly.hidden = star;
    for (const n of ["start", "h1", "h2", "flyby"]) els.form.elements[n].closest("label").hidden = star;
    els.orbit.style.cursor = star ? "pointer" : "";
    if (!star) { if (!local) drawChart(); s.arc = arcOf(); }
    renderOrbit(); describe();
  }

  // Interaction: pick a cell by pointer or arrow keys; change the trip with the form.
  const pickAt = (e) => {
    const r = els.chart.getBoundingClientRect(), b = s.chartBox;
    const i = Math.floor((e.clientX - r.left - b.L) / b.cw), j = N_TOF - 1 - Math.floor((e.clientY - r.top - 8) / b.ch);
    if (i >= 0 && i < N_DEP && j >= 0 && j < N_TOF) { s.pick = { i, j }; draw(); }
  };
  let down = false;
  els.chart.addEventListener("pointerdown", (e) => { down = true; els.chart.setPointerCapture(e.pointerId); pickAt(e); });
  els.chart.addEventListener("pointermove", (e) => down && pickAt(e));
  els.chart.addEventListener("pointerup", () => { down = false; });
  els.chart.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d) return;
    e.preventDefault();
    s.pick = { i: Math.min(Math.max(s.pick.i + d[0] * (e.shiftKey ? 10 : 1), 0), N_DEP - 1), j: Math.min(Math.max(s.pick.j + d[1] * (e.shiftKey ? 10 : 1), 0), N_TOF - 1) };
    draw();
  });
  els.form.addEventListener("change", () => {
    const f = new FormData(els.form);
    const wasStar = s.to >= 100;
    s.from = +f.get("from"); s.to = +f.get("to");
    if (PARENT[s.to] === s.from && s.to === s.from) { s.to = (s.from + 1) % 8; els.form.elements.to.value = s.to; }
    const form = els.form.elements;
    form.h2.disabled = !!f.get("flyby");   // a disabled field is skipped by validation; the checkbox alone means "fly past"
    if (!els.form.checkValidity()) { els.form.reportValidity(); return; }
    const day = Math.floor(fromMs(Date.parse(f.get("start") + "T00:00Z")) / DAY);
    if (Number.isFinite(day)) s.start = day;   // day 0 (1942-01-01) is a real date
    const km = (v, keep) => { const n = Number(v); return v !== "" && Number.isFinite(n) ? Math.min(Math.max(n, 100), 100000) : keep; };
    s.h1 = km(f.get("h1"), s.h1); s.h2 = f.get("flyby") ? -1 : km(f.get("h2"), s.h2 < 0 ? 300 : s.h2);
    const keep = s.g;
    s.engine = +f.get("engine") || 0; s.rider = f.get("rider") || "crew"; s.power = +f.get("power") || 1;
    // A new engine, rider or power changes the slider's top: keep the chosen push if it's still allowed, else clamp to the top.
    const top = topG(s.rider, ENGINES[s.engine], s.power);
    form.g.value = posOf(Math.min(keep, top), top);
    els.form.querySelector(".g").hidden = !ENGINES[s.engine].torch;
    els.form.querySelector(".ion").hidden = s.engine !== ION;
    s.thrown = f.get("thrown") === "on"; s.push = +f.get("push") || 7.6e-5;
    gauge();
    compute();
    const star = s.to >= 100;
    if (star && !wasStar) tween(() => s.zoom, (v) => { s.zoom = v; renderOrbit(); }, 1, 1200);
    else if (!star && wasStar) tween(() => s.zoom, (v) => { s.zoom = v; renderOrbit(); }, 0, 1200);
  });
  // Clicking a star on the map picks it.
  els.orbit.addEventListener("click", (e) => {
    if (s.to < 100 || s.zoom < 0.95) return;
    const b = els.orbit.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    const hit = s.shown.reduce((m, h) => ((h.x - x) ** 2 + (h.y - y) ** 2 < m.d ? { d: (h.x - x) ** 2 + (h.y - y) ** 2, h } : m), { d: 400 }).h;
    if (hit) { els.form.elements.to.value = 100 + ALL.indexOf(hit.s); els.form.dispatchEvent(new Event("change", { bubbles: true })); }
  });
  let anim = 0;
  els.fly.addEventListener("click", () => {
    cancelAnimationFrame(anim);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { drawOrbit(1); return; }
    const t0 = performance.now();
    const step = (now) => { const p = Math.min((now - t0) / 4000, 1); drawOrbit(p); if (p < 1) anim = requestAnimationFrame(step); };
    anim = requestAnimationFrame(step);
  });
  new ResizeObserver(() => s.values && draw()).observe(els.chart);
  new ResizeObserver(() => s.values && renderOrbit()).observe(els.orbit);
  // Other stars as destinations, if this build of the core can time the trip.
  if (w.torch_distance) {
    const group = document.createElement("optgroup"); group.label = "Other stars";
    group.append(...ALL.map((st, i) => Object.assign(document.createElement("option"), { value: 100 + i, textContent: `${st.name} (${st.ly} ly)` })));
    els.form.elements.to.append(group);
  }
  compute();
  return { probes(deep) { s.probes = probesOf(deep); if (s.to >= 100) { renderOrbit(); describe(); } } };
}
