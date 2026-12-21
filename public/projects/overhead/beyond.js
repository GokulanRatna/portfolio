// Beyond Earth: the Solar System from above (ecliptic plane), Sun in the middle. Distance is drawn on a log scale so
// Mercury and Voyager 1 fit on one screen; the rings mark 1, 10 and 100 AU so the squeeze stays honest.
import { DAY } from "./time.js";

const SOFT = 0.3;                          // AU where the log scale starts to bite
const MAX = 210;                           // AU at the edge of the drawing
const scale = (r) => Math.log10(1 + r / SOFT) / Math.log10(1 + MAX / SOFT);

/** Index of the last row at or before time t in a block (rows: day, sec, x, y, z). */
function at(rows, start, count, t) {
  let lo = 0, hi = count - 1;
  if (count === 0 || rows[start * 5] * DAY + rows[start * 5 + 1] > t) return -1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (rows[(start + mid) * 5] * DAY + rows[(start + mid) * 5 + 1] <= t) lo = mid; else hi = mid - 1; }
  return lo;
}

export function beyond(canvas, rows, bodies) {
  const g = canvas.getContext("2d");
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  let shown = [];

  function xy(x, y, cx, cy, R) {
    const r = Math.hypot(x, y), k = r ? scale(r) * R / r : 0;
    return [cx + x * k, cy - y * k];
  }

  function draw(t) {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = w * dpr; canvas.height = h * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 18, ink = css("--ink"), pink = css("--pink");
    g.font = "500 13px Archivo"; g.fontStretch = "condensed"; g.textBaseline = "middle";

    // Distance rings.
    g.strokeStyle = ink; g.fillStyle = ink; g.globalAlpha = 0.25; g.lineWidth = 1;
    for (const au of [1, 10, 100]) { const r = scale(au) * R; g.beginPath(); g.arc(cx, cy, r, 0, 2 * Math.PI); g.stroke(); g.fillText(`${au} AU`, cx + 4, cy - r - 7); }
    g.globalAlpha = 1;
    g.beginPath(); g.arc(cx, cy, 5, 0, 2 * Math.PI); g.fill();

    shown = [];
    const boxes = [];   // label rectangles already drawn, so names never sit on top of each other
    const label = (text, px, py, force) => {
      const wd = g.measureText(text).width, box = [px + 8, py - 8, px + 12 + wd, py + 8];
      if (!force && boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return;
      boxes.push(box); g.fillStyle = ink; g.fillText(text, px + 8, py);
    };
    const RECENT = 3 * 365.25 * DAY;
    for (const b of [...bodies].sort((a, c) => (a.kind === "planet") - (c.kind === "planet"))) {
      const i = at(rows, b.start, b.count, t);
      const planet = b.kind === "planet";
      const lastT = rows[(b.start + b.count - 1) * 5] * DAY + rows[(b.start + b.count - 1) * 5 + 1];
      if (!planet && (i < 1 || t > lastT + 30 * DAY)) continue;   // not launched yet, or the mission's track has ended
      // Planets: the whole orbit as a faint ring. Probes: the path flown, the last three years in pink.
      const path = (from, to) => {
        g.beginPath();
        for (let j = from; j <= to; j++) { const o = (b.start + j) * 5, [px, py] = xy(rows[o + 2], rows[o + 3], cx, cy, R); j > from ? g.lineTo(px, py) : g.moveTo(px, py); }
      };
      if (planet) { path(0, b.count - 1); g.strokeStyle = ink; g.globalAlpha = 0.3; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1; }
      else {
        let k = i; while (k > 0 && t - (rows[(b.start + k) * 5] * DAY) < RECENT) k--;
        if (k > 0) { path(0, k); g.strokeStyle = ink; g.globalAlpha = 0.12; g.lineWidth = 1; g.stroke(); g.globalAlpha = 1; }
        path(k, i); g.strokeStyle = pink; g.lineWidth = 2; g.stroke();
      }
      if (i < 0) continue;
      const o = (b.start + i) * 5, [px, py] = xy(rows[o + 2], rows[o + 3], cx, cy, R);
      g.fillStyle = planet ? ink : pink;
      g.beginPath(); g.arc(px, py, planet ? 4 : 5, 0, 2 * Math.PI); g.fill();
      if (!planet) { g.strokeStyle = ink; g.lineWidth = 1.5; g.stroke(); }
      label(b.name, px, py, planet);
      shown.push({ b, px, py, au: Math.hypot(rows[o + 2], rows[o + 3], rows[o + 4]), ended: false });
    }
  }

  return {
    draw,
    /** The body or craft nearest a pixel, within 14 px. */
    pick(px, py) {
      let best = null, d = 196;
      for (const s of shown) { const dd = (s.px - px) ** 2 + (s.py - py) ** 2; if (dd < d) { d = dd; best = s; } }
      return best;
    },

  };
}
