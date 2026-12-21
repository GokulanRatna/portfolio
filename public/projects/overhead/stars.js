// Nearby stars: where the probes leaving the Solar System are heading, the way to the middle of the Milky Way,
// and how long a fusion or antimatter ship would take to reach another star (constant push, relativity in Rust).
import { ENGINES, MAX_RATIO, gOf, fuel, feel, showG, limits, topSpeed } from "./planner.js";

const LY_AU = 63241.077, G0 = 9.80665, OBL = 23.4393 * Math.PI / 180;
const hms = (h, m, s) => (h + m / 60 + s / 3600) * 15;
const dms = (d, m, s) => Math.sign(d || 1) * (Math.abs(d) + m / 60 + s / 3600);
// Position (J2000) and distance from SIMBAD / NASA Exoplanet Archive, rounded. `planets`: planets confirmed around it.
export const STARS = [
  { name: "Proxima Centauri", ra: hms(14, 29, 43), dec: dms(-62, 40, 46), ly: 4.24, planets: true },
  { name: "Barnard's Star", ra: hms(17, 57, 48), dec: dms(4, 41, 36), ly: 5.96, planets: true },
  { name: "Wolf 359", ra: hms(10, 56, 29), dec: dms(7, 0, 53), ly: 7.86 },
  { name: "Lalande 21185", ra: hms(11, 3, 20), dec: dms(35, 58, 12), ly: 8.31, planets: true },
  { name: "Sirius", ra: hms(6, 45, 9), dec: dms(-16, 42, 58), ly: 8.6 },
  { name: "Ross 248", ra: hms(23, 41, 55), dec: dms(44, 10, 30), ly: 10.3 },
  { name: "Epsilon Eridani", ra: hms(3, 32, 56), dec: dms(-9, 27, 30), ly: 10.5, planets: true },
  { name: "Tau Ceti", ra: hms(1, 44, 4), dec: dms(-15, 56, 15), ly: 11.9, planets: true },
  { name: "Gliese 445", ra: hms(11, 47, 41), dec: dms(78, 41, 28), ly: 17.1 },
  { name: "TRAPPIST-1", ra: hms(23, 6, 29), dec: dms(-5, 2, 29), ly: 40.7, planets: true },
  { name: "Aldebaran", ra: hms(4, 35, 55), dec: dms(16, 30, 33), ly: 65 },
];
const CENTRE = { name: "Centre of the Milky Way", ra: hms(17, 45, 40), dec: dms(-29, 0, 28), ly: 26700 };
// What the probes are on course for, as published by NASA/JPL (stars move too, so these aren't straight-line guesses).
const COURSE = {
  "Voyager 1": "passes 1.6 light years from Gliese 445 in about 40,000 years",
  "Voyager 2": "passes 1.7 light years from Ross 248 in about 40,000 years",
  "Pioneer 10": "drifts towards Aldebaran, about 2 million years away",
  "Pioneer 11": "drifts towards the constellation Aquila, passing a star in about 4 million years",
  "New Horizons": "heads towards Sagittarius, near the direction of the Milky Way's centre",
};

/** Unit vector in the ecliptic frame (the frame the probe data uses) for a sky position. */
function ecl(ra, dec) {
  const a = ra * Math.PI / 180, d = dec * Math.PI / 180;
  const x = Math.cos(d) * Math.cos(a), y = Math.cos(d) * Math.sin(a), z = Math.sin(d);
  return [x, y * Math.cos(OBL) + z * Math.sin(OBL), -y * Math.sin(OBL) + z * Math.cos(OBL)];
}

export function stars(core, deep, els) {
  const w = core.exports, out = w.alloc(6), g = els.map.getContext("2d");
  const css = getComputedStyle(document.documentElement);
  const ink = css.getPropertyValue("--ink").trim(), pink = css.getPropertyValue("--pink").trim();
  // Probes leaving: last two samples give position, heading and speed.
  const probes = (deep?.bodies ?? []).filter((b) => COURSE[b.name]).map((b) => {
    const r = deep.rows, o = (b.start + b.count - 1) * 5, p = (b.start + b.count - 2) * 5;
    const dt = (r[o] - r[p]) + (r[o + 1] - r[p + 1]) / 86400;
    const v = [0, 1, 2].map((k) => (r[o + 2 + k] - r[p + 2 + k]) / dt);   // AU per day
    const au = Math.hypot(r[o + 2], r[o + 3], r[o + 4]);
    return { name: b.name, pos: [r[o + 2], r[o + 3], r[o + 4]], au, v, kms: Math.hypot(...v) * 149597870.7 / 86400 };
  });
  const all = STARS.map((s) => ({ ...s, u: ecl(s.ra, s.dec) }));
  const centre = { ...CENTRE, u: ecl(CENTRE.ra, CENTRE.dec) };
  let picked = all[0], rider = "crew", engine = 4, shown = [];

  // Log distance: 0.001 ly (63 AU, where the Voyagers are) at the middle, 100 ly at the edge.
  const rad = (ly, R) => R * Math.max(0, Math.log10(ly / 0.001)) / 5;
  function draw() {
    const W = els.map.clientWidth, H = W, dpr = devicePixelRatio || 1;
    els.map.width = W * dpr; els.map.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = W / 2, cy = H / 2, R = W / 2 - 34;
    g.clearRect(0, 0, W, H); g.font = "500 12px Archivo"; g.textBaseline = "middle";
    g.strokeStyle = ink; g.fillStyle = ink; g.globalAlpha = 0.25;
    for (const ly of [0.01, 0.1, 1, 10, 100]) {
      g.beginPath(); g.arc(cx, cy, rad(ly, R), 0, 2 * Math.PI); g.stroke();
      g.fillText(`${ly} ly`, cx + 4, cy - rad(ly, R) - 7);
    }
    g.globalAlpha = 1;
    const at = (u, ly) => { const a = Math.atan2(u[1], u[0]), r = rad(ly, R); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
    // The Milky Way's centre: off the chart, so an arrow at the rim.
    const [ex, ey] = at(centre.u, 100), a = Math.atan2(ey - cy, ex - cx);
    g.strokeStyle = ink; g.lineWidth = 2; g.setLineDash([6, 5]);
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke(); g.setLineDash([]);
    g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - 12 * Math.cos(a - 0.4), ey - 12 * Math.sin(a - 0.4));
    g.lineTo(ex - 12 * Math.cos(a + 0.4), ey - 12 * Math.sin(a + 0.4)); g.closePath(); g.fill();
    g.textAlign = ex < cx ? "left" : "right";
    g.fillText("to the centre of the Milky Way, 26,700 ly", ex + (ex < cx ? 10 : -10), ey + 14);
    g.textAlign = "left";
    shown = [];
    const boxes = [];
    const label = (text, x, y) => {   // try right, then left, then skip: no overlapping or clipped names
      const wd = g.measureText(text).width;
      for (const left of [false, true]) {
        const x0 = left ? x - 13 - wd : x + 13, box = [x0 - 2, y - 8, x0 + wd + 2, y + 8];
        if (box[0] < 0 || box[2] > W) continue;
        if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
        boxes.push(box); g.fillText(text, x0, y); return;
      }
    };
    for (const s of [picked, ...all.filter((s) => s !== picked)]) {
      const [x, y] = at(s.u, s.ly);
      g.fillStyle = s === picked ? pink : ink;
      g.beginPath(); g.arc(x, y, s === picked ? 7 : 5, 0, 2 * Math.PI); g.fill();
      if (s.planets) { g.strokeStyle = ink; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 10, 0, 2 * Math.PI); g.stroke(); }
      g.fillStyle = ink; label(s.name, x, y);
      shown.push({ s, x, y });
    }
    for (const p of probes) {
      const ly = p.au / LY_AU, u = p.v.map((k) => k / Math.hypot(...p.v));
      const [x, y] = at(p.pos.map((k) => k / p.au), ly), [hx, hy] = at(u, 100);
      g.strokeStyle = pink; g.lineWidth = 1.5; g.globalAlpha = 0.6;
      g.beginPath(); g.moveTo(x, y); g.lineTo(hx, hy); g.stroke(); g.globalAlpha = 1;
      g.fillStyle = pink; g.beginPath(); g.arc(x, y, 3, 0, 2 * Math.PI); g.fill();
      g.fillStyle = ink; label(p.name, hx, hy);
    }
    g.fillStyle = ink; g.beginPath(); g.arc(cx, cy, 3, 0, 2 * Math.PI); g.fill();
  }

  function describe() {
    const eng = ENGINES[engine], gee = gOf(+els.form.elements.g.value, rider);
    els.form.querySelector("#sg-out").textContent = `${showG(gee)} g`;
    els.form.querySelector("#sg-feel").textContent = feel(gee);
    els.form.elements.g.setAttribute("aria-valuetext", `${showG(gee)} g. ${feel(gee)}`);
    const trip = (e) => (w.torch_distance(picked.ly * LY_AU, gee * G0, e.isp, MAX_RATIO, out) ? [...new Float32Array(w.memory.buffer, out, 6)] : null);
    const mine = trip(eng);
    const yrs = (d) => (d < 730 ? `${Math.round(d)} days` : `${(d / 365.25).toLocaleString("en-GB", { maximumFractionDigits: d > 3650 ? 0 : 1 })} years`);
    const v1 = probes.find((p) => p.name === "Voyager 1");
    const p = (text, className) => Object.assign(document.createElement("p"), { textContent: text, className: className ?? "" });
    if (!mine) { els.says.replaceChildren(p("Out of reach", "big")); return; }
    const [days, shipDays, , , ratio, peak] = mine, coasts = Math.abs(peak - topSpeed(eng)) < 1e-4;
    // Both theoretical drives side by side: the gap is the point.
    const rows = ENGINES.filter((e) => e.torch).map((e) => {
      const t = trip(e);
      const li = document.createElement("li");
      li.textContent = `${e.name.replace(" (theoretical)", "")}: ${t ? `${yrs(t[0])} on Earth, ${yrs(t[1])} aboard, top speed ${(t[5] * 100).toFixed(1)}% of light speed` : "out of reach"}`;
      if (e === eng) li.className = "mine";
      return li;
    });
    const table = Object.assign(document.createElement("ul"), { className: "versus" }); table.append(...rows);
    els.says.replaceChildren(
      p(yrs(days), "big"),
      p(`To ${picked.name}, ${picked.ly} light years away, with ${eng.short} pushing at ${showG(gee)} g. ` +
        (coasts ? `It reaches ${(peak * 100).toFixed(1)}% of light speed, the fastest its fuel allows if it still wants to stop, then coasts most of the way. `
                : `It speeds up to halfway, peaking at ${(peak * 100).toFixed(1)}% of light speed, then brakes. `) +
        `Aboard, ${yrs(shipDays)} pass. To do it, ${fuel(ratio)}.`),
      table,
      p(limits(eng)),
      p(v1 ? `Voyager 1, our fastest probe leaving the Solar System at ${v1.kms.toFixed(1)} km/s, would take ${Math.round(picked.ly * LY_AU / (v1.kms / 149597870.7 * 86400 * 365.25)).toLocaleString("en-GB")} years.` : ""),
      p(rider === "crew" ? "With people aboard, the ceiling is what a body can take for years at a time: about 1 g."
                         : "A probe can take far more push, but past a point more push barely helps: the exhaust speed caps how fast it can go."),
    );
  }

  els.form.addEventListener("input", () => {
    const f = new FormData(els.form);
    engine = +f.get("engine"); rider = f.get("rider"); picked = all[+f.get("star")];
    draw(); describe();
  });
  els.map.addEventListener("click", (e) => {
    const b = els.map.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    const hit = shown.reduce((m, h) => ((h.x - x) ** 2 + (h.y - y) ** 2 < m.d ? { d: (h.x - x) ** 2 + (h.y - y) ** 2, h } : m), { d: 400 }).h;
    if (hit) { els.form.elements.star.value = all.indexOf(hit.s); els.form.dispatchEvent(new Event("input")); }
  });
  els.probes.replaceChildren(...probes.map((p) => Object.assign(document.createElement("li"), {
    textContent: `${p.name}: ${(p.au).toFixed(0)} AU out, moving at ${p.kms.toFixed(1)} km/s. It ${COURSE[p.name]}.` })));
  new ResizeObserver(draw).observe(els.map);
  draw(); describe();
}
