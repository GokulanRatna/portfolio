// Nearby stars: the data, the probes leaving the Solar System, and a drawing of them on a log map. The trip planner
// (planner.js) zooms its orbit view out to this map when the destination is a star, and writes the trip readout.

export const LY_AU = 63241.077;
const OBL = 23.4393 * Math.PI / 180;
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
export const COURSE = {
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

/** Probes leaving, from the Horizons tracks: the last two samples give position, heading and speed. */
export function probesOf(deep) {
  return (deep?.bodies ?? []).filter((b) => COURSE[b.name]).map((b) => {
    const r = deep.rows, o = (b.start + b.count - 1) * 5, p = (b.start + b.count - 2) * 5;
    const dt = (r[o] - r[p]) + (r[o + 1] - r[p + 1]) / 86400;
    const v = [0, 1, 2].map((k) => (r[o + 2 + k] - r[p + 2 + k]) / dt);   // AU per day
    const au = Math.hypot(r[o + 2], r[o + 3], r[o + 4]);
    return { name: b.name, pos: [r[o + 2], r[o + 3], r[o + 4]], au, v, kms: Math.hypot(...v) * 149597870.7 / 86400 };
  });
}
export const ALL = STARS.map((s) => ({ ...s, u: ecl(s.ra, s.dec) }));
const CENTRE_U = ecl(CENTRE.ra, CENTRE.dec);

/**
 * Draw the star map over the orbit view. o: { W, H, cx, cy, R (rim, px), rad(au) -> px, alpha, picked, probes, ink, pink }.
 * Returns where each star landed, for clicking.
 */
export function drawStars(g, o) {
  const { W, cx, cy, R, rad, picked, probes, ink, pink } = o, shown = [];
  const alpha = (x) => { g.globalAlpha = x * o.alpha; };
  g.font = "500 12px Archivo"; g.fontStretch = "condensed"; g.textBaseline = "middle"; g.textAlign = "left";
  g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = 1;
  for (const ly of [0.01, 0.1, 1, 10, 100]) {
    const r = rad(ly * LY_AU); if (r > R + 1) continue;
    alpha(0.25); g.beginPath(); g.arc(cx, cy, r, 0, 2 * Math.PI); g.stroke();
    g.fillText(`${ly} ly`, cx + 4, cy - r - 7);
  }
  const at = (u, au) => { const a = Math.atan2(u[1], u[0]), r = rad(au); return [cx + r * Math.cos(a), cy - r * Math.sin(a)]; };
  const rim = (u) => { const a = Math.atan2(u[1], u[0]); return [cx + R * Math.cos(a), cy - R * Math.sin(a)]; };
  // The Milky Way's centre: off the chart, so an arrow at the rim.
  alpha(1);
  const [ex, ey] = rim(CENTRE_U), a = Math.atan2(ey - cy, ex - cx);
  g.lineWidth = 2; g.setLineDash([6, 5]);
  g.beginPath(); g.moveTo(cx, cy); g.lineTo(ex, ey); g.stroke(); g.setLineDash([]);
  g.beginPath(); g.moveTo(ex, ey); g.lineTo(ex - 12 * Math.cos(a - 0.4), ey - 12 * Math.sin(a - 0.4));
  g.lineTo(ex - 12 * Math.cos(a + 0.4), ey - 12 * Math.sin(a + 0.4)); g.closePath(); g.fill();
  const boxes = [];
  const place = (lines, x, y, side) => {   // keep the words on the canvas
    const wd = Math.max(...lines.map((t) => g.measureText(t).width));
    const x0 = Math.min(Math.max(side < 0 ? x - 12 - wd : x + 12, 4), W - 4 - wd);
    const y0 = Math.min(Math.max(y, 12), o.H - 12 - 16 * (lines.length - 1));
    lines.forEach((t, k) => g.fillText(t, x0, y0 + 16 * k));
    boxes.push([x0 - 2, y0 - 8, x0 + wd + 2, y0 + 16 * lines.length - 8]);
  };
  place(["to the centre of the", "Milky Way, 26,700 ly"], ex, ey + (ey < cy ? 22 : -22), ex < cx ? 1 : -1);
  const label = (text, x, y) => {   // try right, then left, then skip: no overlapping or clipped names
    const wd = g.measureText(text).width;
    for (const left of [false, true]) {
      const x0 = left ? x - 13 - wd : x + 13, box = [x0 - 2, y - 8, x0 + wd + 2, y + 8];
      if (box[0] < 0 || box[2] > W) continue;
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      boxes.push(box); g.fillText(text, x0, y); return;
    }
  };
  for (const s of [picked, ...ALL.filter((s) => s !== picked)]) {
    if (rad(s.ly * LY_AU) > R + 1) continue;
    const [x, y] = at(s.u, s.ly * LY_AU);
    alpha(1); g.fillStyle = s === picked ? pink : ink;
    g.beginPath(); g.arc(x, y, s === picked ? 7 : 5, 0, 2 * Math.PI); g.fill();
    if (s.planets) { g.strokeStyle = ink; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 10, 0, 2 * Math.PI); g.stroke(); }
    g.fillStyle = ink; label(s.name, x, y);
    shown.push({ s, x, y });
  }
  for (const p of probes) {
    if (rad(p.au) > R + 1) continue;
    const u = p.v.map((k) => k / Math.hypot(...p.v));
    const [x, y] = at(p.pos.map((k) => k / p.au), p.au), [hx, hy] = rim(u);
    g.strokeStyle = pink; g.lineWidth = 1.5; alpha(0.6);
    g.beginPath(); g.moveTo(x, y); g.lineTo(hx, hy); g.stroke(); alpha(1);
    g.fillStyle = pink; g.beginPath(); g.arc(x, y, 3, 0, 2 * Math.PI); g.fill();
    g.fillStyle = ink; label(p.name, hx, hy);
  }
  g.globalAlpha = 1;
  return shown;
}
