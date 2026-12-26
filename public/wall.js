// The wall of numbers. Every numeral is a cloud of dots, one for each thing it counts, and
// opening it sends those same dots off to become a chart. One WebGL canvas draws everything;
// without WebGL the numerals are ordinary text and the pages still work.
import { latest } from "/app.js";
import { layout, STROKE } from "/digits.js";
import { decode } from "/projects/perth/logic.js";
import { parse } from "/projects/ohm/logic.js";
import { generate } from "/projects/dashboard/logic.js";

const $ = (s) => document.querySelector(s);
const root = document.documentElement, body = document.body, wall = $("#work");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const count = (n) => Math.round(n).toLocaleString("en-GB");
const json = (url) => fetch(url).then((r) => { if (!r.ok) throw Error(url); return r.json(); });

// Sampled from myphoto.jpeg: the big screen, the globe lamps, the skylight, the floor, the brogues.
const DARK = [9, 25, 53], LAMP = [254, 255, 197], SKY = [186, 216, 226], FLOOR = [222, 190, 165],
  SHOE = [237, 168, 140], STEEL = [112, 138, 200];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ---------- shapes. A cloud is { n, xy, size, rgb }: positions, diameters and colours.
const cloud = (n) => ({ n, xy: new Float32Array(n * 2), size: new Float32Array(n), rgb: new Uint8Array(n * 4).fill(255) });
function tint(c, i, rgb) { c.rgb.set(rgb, i * 4); }

const svgPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
function along(text, n, stretch) {  // few dots: lay them in lanes along each stroke, as if drawn by hand
  const { width, lines } = layout(text, stretch);
  const lengths = lines.map(({ d }) => { svgPath.setAttribute("d", d); return svgPath.getTotalLength(); });
  const total = lengths.reduce((a, b) => a + b, 0);
  const lanes = Math.max(1, Math.round(Math.sqrt(STROKE * n / total)));
  const out = [];
  let used = 0, sofar = 0;
  lines.forEach(({ d, x }, l) => {
    sofar += lengths[l];
    const share = Math.round(n * sofar / total) - used;
    used += share;
    svgPath.setAttribute("d", d);
    for (let i = 0; i < share; i++) {
      const lane = i % lanes, steps = Math.ceil(share / lanes);
      const at = (Math.floor(i / lanes) + .5) / steps * lengths[l];
      const p = svgPath.getPointAtLength(at), a = svgPath.getPointAtLength(Math.max(0, at - .5)), b = svgPath.getPointAtLength(at + .5);
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, off = (lane - (lanes - 1) / 2) * STROKE / lanes;
      out.push(x + p.x - (b.y - a.y) / len * off, p.y + (b.x - a.x) / len * off);
    }
  });
  return { width, xy: out, pitch: Math.min(STROKE / lanes, total * lanes / n) };
}

function packed(text, n, stretch) {  // many dots: a honeycomb cut to the shape of the numeral, left to right
  const { width, lines } = layout(text, stretch), k = 6, top = 4;
  const c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
  c.width = Math.ceil(width * k); c.height = 124 * k;
  ctx.lineWidth = STROKE;
  ctx.lineJoin = "round";
  for (const { d, x } of lines) {
    ctx.setTransform(k, 0, 0, k, x * k, top * k);
    ctx.stroke(new Path2D(d));
  }
  const px = ctx.getImageData(0, 0, c.width, c.height).data, W = c.width, H = c.height;
  const walk = (p, hit) => {
    let found = 0;
    for (let col = 0, x = p / 2; x * k < W; x += p * .866, col++)
      for (let y = col % 2 ? p / 2 : 0; y * k < H; y += p)
        if (px[((y * k | 0) * W + (x * k | 0)) * 4 + 3] > 127) { found++; hit?.(x, y - top); }
    return found;
  };
  let lo = .02, hi = 20;
  for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (walk(mid) >= n) lo = mid; else hi = mid; }
  const all = [];
  const found = walk(lo, (x, y) => all.push(x, y));
  const xy = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { const j = Math.floor(i * found / n); xy[i * 2] = all[j * 2]; xy[i * 2 + 1] = all[j * 2 + 1]; }
  return { width, xy, pitch: lo };
}

const cache = new Map();
function numeral(text, n, box, how = n > 900 ? packed : along) {
  // as wide as the box allows, within reason
  const stretch = Math.round(Math.min(1.8, Math.max(1, box.w / box.h * 100 / layout(text).width)) * 20) / 20;
  const key = [text, n, stretch].join();
  if (!cache.has(key)) cache.set(key, how(text, n, stretch));
  return cache.get(key);
}

// Fit a numeral into a box: full height if there's room, sitting on the box's floor.
function place(shape, n, box, paint, plump = 1) {
  const s = Math.min(box.w / shape.width, box.h / 100), c = cloud(n);
  for (let i = 0; i < n; i++) {
    c.xy[i * 2] = box.x + shape.xy[i * 2] * s;
    c.xy[i * 2 + 1] = box.y + box.h - (100 - shape.xy[i * 2 + 1]) * s;
    c.size[i] = shape.pitch * s * plump;
    paint(c, i);
  }
  return c;
}

// Columns of dots, as large as will fit. Returns the dots and each column's top.
function columns(counts, box, rgb) {
  const wide = box.w / counts.length;
  let d = Math.min(wide, 16);
  const across = (d) => Math.max(1, Math.floor(wide * .86 / d));
  while (d > .5 && counts.some((v) => Math.ceil(v / across(d)) * d > box.h)) d *= .97;
  const c = cloud(counts.reduce((a, b) => a + b, 0)), a = across(d), tops = [];
  let i = 0;
  counts.forEach((v, col) => {
    for (let j = 0; j < v; j++, i++) {
      c.xy[i * 2] = box.x + col * wide + (j % a + .5) * d;
      c.xy[i * 2 + 1] = box.y + box.h - (Math.floor(j / a) + .5) * d;
      c.size[i] = d * .84;
      tint(c, i, rgb);
    }
    tops.push({ x: box.x + col * wide + a * d / 2, y: box.y + box.h - Math.ceil(v / a) * d });
  });
  return { c, tops };
}

// ---------- the exhibits
const metric = (key) => latest?.metrics.find((m) => m.key === key)?.value;
const inset = (b, t, r, bt, l) => ({ x: b.x + l, y: b.y + t, w: b.w - l - r, h: b.h - t - bt });
let flows, sales, photo, grid, sky, lift = { kg: 80, reps: 12, sets: 3 };
const fees = new Map();
for (const r of generate()) fees.set(r.client, (fees.get(r.client) ?? 0) + r.net);

const exhibits = [
  { slug: "intrusion", shape: 0, plump: 1.15,
    ready: () => flows,
    n: () => flows.n_attack + flows.n_normal,
    sort() {  // attacks in order of score, then normal traffic likewise: the model's verdict cuts each in two
      const t = Number($("#threshold").value);
      return [flows.flagged_attack[t], flows.n_attack, flows.n_attack + flows.n_normal - flows.flagged_normal[t]];
    },
    paint(c, i) {
      const [caught, attacks, passed] = this.cuts ??= this.sort();
      tint(c, i, i < caught ? SKY : i < attacks ? DARK : i < passed ? FLOOR : DARK);
    },
    open(box, label) {
      const [caught, attacks, passed] = this.cuts = this.sort(), all = this.n(), gap = 46, b = inset(box, 26, 0, 26, 0);
      const c = cloud(all), between = 18, left = (b.w - between) * attacks / all, wr = b.w - left - between;
      // Tiles of 100 flows on whole device pixels, as big as will fit, or the rows shimmer.
      const tall = (n, w, T) => Math.ceil(n / 100 / Math.floor(w / T)) * T;
      let T = Math.ceil(Math.sqrt((b.w - between) * b.h / all) * 10 * ratio) / ratio;
      while (T * ratio > 4 && Math.max(tall(caught, left, T) + tall(attacks - caught, left, T),
        tall(passed - attacks, wr, T) + tall(all - passed, wr, T)) > b.h - gap) T -= 1 / ratio;
      const cell = (T - Math.max(1, Math.round(T * ratio * .14)) / ratio) / 10;
      const block = (from, to, x, w, y) => {
        const a = Math.floor(w / T), x0 = Math.round(x * ratio) / ratio, y0 = Math.round(y * ratio) / ratio;
        for (let i = from; i < to; i++) {
          const tile = Math.floor((i - from) / 100), j = (i - from) % 100;
          c.xy[i * 2] = x0 + tile % a * T + (j % 10 + .5) * cell;
          c.xy[i * 2 + 1] = y0 + Math.floor(tile / a) * T + (Math.floor(j / 10) + .5) * cell;
          c.size[i] = cell * 1.1;
          this.paint(c, i);
        }
        return y + tall(to - from, w, T);
      };
      const right = b.x + left + between;
      const y1 = block(0, caught, b.x, left, b.y), y2 = block(attacks, passed, right, wr, b.y);
      block(caught, attacks, b.x, left, y1 + gap - 8);
      block(passed, all, right, wr, y2 + gap - 8);
      label(`${count(caught)} attacks caught`, b.x, b.y - 26);
      label(`${count(attacks - caught)} missed`, b.x, y1 + 8);
      const [x, side] = wr < 150 ? [b.x + b.w, "end"] : [right, ""];
      label(`${count(passed - attacks)} let through`, x, b.y - 26, side);
      label(`${count(all - passed)} false alarms`, x, y2 + 8, side);
      return c;
    } },

  { slug: "about", shape: 0, plump: 1.15,
    ready: () => photo,
    n: () => photo.n,
    form(box) {  // cut the 1 into as many slices as the photo has columns, so the photo stays upright in it
      const shape = numeral(this.text(), photo.n, box), { rows } = photo;
      if (!shape.sorted) {
        const dots = Array.from({ length: photo.n }, (_, i) => [shape.xy[i * 2], shape.xy[i * 2 + 1]]);
        shape.xy = new Float32Array(Array.from({ length: photo.cols }, (_, c) =>
          dots.slice(c * rows, (c + 1) * rows).sort((a, b) => a[1] - b[1])).flat(2));
        shape.sorted = true;
      }
      return shape;
    },
    paint(c, i) { c.rgb.set(photo.rgb.subarray(i * 4, i * 4 + 4), i * 4); },
    open() {
      const r = rect($("#about img")), c = cloud(photo.n), p = r.h / photo.rows;
      for (let i = 0; i < c.n; i++) {
        c.xy[i * 2] = r.x + (Math.floor(i / photo.rows) + .5) * r.w / photo.cols;
        c.xy[i * 2 + 1] = r.y + (i % photo.rows + .5) * p;
        // full dots in the middle, dwindling unevenly to nothing, so the photo has no edge
        const u = (Math.floor(i / photo.rows) + .5) / photo.cols, v = (i % photo.rows + .5) / photo.rows;
        const out = (Math.abs(u * 2 - 1) ** 3 + Math.abs(v * 2 - 1) ** 3) ** (1 / 3);  // 1 all along a rounded outline
        const edge = (1 - out) / 2 + .012 * (Math.sin(u * 19 + v * 8) + Math.sin(v * 25 - u * 6) - 1);
        c.size[i] = p * 1.25 * Math.min(1, Math.max(0, edge / .2)) ** .8;
        this.paint(c, i);
      }
      return c;
    } },

  { slug: "perth", shape: 0, plump: 1.25,
    ready: () => sales,
    n: () => sales.length,
    paint(c, i) { tint(c, i, sales[i].rgb); },
    open(box) {
      const lat = sales.map((s) => s.row[0]), cos = Math.cos(32 * Math.PI / 180);
      const south = Math.min(...lat), north = Math.max(...lat), west = sales[0].row[1], east = sales.at(-1).row[1];
      const s = Math.min((box.h - 8) / (north - south), box.w / ((east - west) * cos)), c = cloud(sales.length);
      const x0 = box.x + (box.w - (east - west) * cos * s) / 2;
      sales.forEach(({ row }, i) => {
        c.xy[i * 2] = x0 + (row[1] - west) * cos * s;
        c.xy[i * 2 + 1] = box.y + 4 + (north - row[0]) * s;
        c.size[i] = Math.max(2, box.h / 230);
        this.paint(c, i);
      });
      return c;
    } },

  { slug: "f1", shape: 0, plump: 1.05,
    ready: () => grid,
    n: () => grid.total,
    paint(c, i) { tint(c, i, grid.marks[i] === "P" ? LAMP : grid.marks[i] === "N" ? STEEL : SKY); },
    open(box, label) {
      const b = inset(box, 30, 0, 34, 0), { c, tops } = columns(grid.seasons.map(([, m]) => m.length), b, STEEL);
      for (let i = 0; i < c.n; i++) this.paint(c, i);
      label("1950", b.x, b.y + b.h + 8);
      label(String(grid.seasons.at(-1)[0]), b.x + b.w, b.y + b.h + 8, "end");
      const big = grid.seasons.reduce((m, s, i) => (s[1].length > grid.seasons[m][1].length ? i : m), 0);
      label(`${grid.seasons[big][1].length} races in ${grid.seasons[big][0]}`, Math.min(b.x + b.w - 60, tops[big].x), tops[big].y - 26, "mid");
      return c;
    } },

  { slug: "overhead", shape: 0, plump: 1.05,
    ready: () => sky,
    n: () => sky.total,
    paint(c, i) { tint(c, i, sky.lit[i] ? LAMP : STEEL); },
    open(box, label) {
      const b = inset(box, 30, 0, 34, 0), { c, tops } = columns(sky.years.map(([, o, x]) => o + x), b, STEEL);
      for (let i = 0; i < c.n; i++) this.paint(c, i);
      label(String(sky.years[0][0]), b.x, b.y + b.h + 8);
      label(String(sky.years.at(-1)[0]), b.x + b.w, b.y + b.h + 8, "end");
      const big = sky.years.reduce((m, y, i) => (y[1] + y[2] > sky.years[m][1] + sky.years[m][2] ? i : m), 0);
      const [yr, o, x] = sky.years[big];
      label(`${(o + x).toLocaleString("en-GB")} in ${yr}`, Math.min(b.x + b.w - 60, tops[big].x), tops[big].y - 26, "mid");
      return c;
    } },

  { slug: "ohm", shape: 0, plump: .92,
    ready: () => true,
    n: () => 2880,
    paint(c, i) { tint(c, i, SHOE); },
    open(box, label) {
      const { kg, reps, sets } = lift, most = Math.ceil(kg), b = inset(box, 4, 0, 4, 0);
      const c = cloud(Math.round(kg * reps * sets)), cellW = b.w / reps, cellH = b.h / sets, head = Math.min(26, cellH * .3);
      let d = 14;
      const across = (d) => Math.max(1, Math.floor(cellW * .82 / d));
      while (d > .4 && Math.ceil(most / across(d)) * d > (cellH - head) * .88) d *= .97;
      const a = across(d);
      for (let i = 0, rep = 0, start = 0; i < c.n; i++) {
        while (i >= Math.round(kg * (rep + 1))) start = Math.round(kg * ++rep);  // half kilos even out
        const j = i - start, set = Math.floor(rep / reps);
        c.xy[i * 2] = b.x + rep % reps * cellW + (j % a + .5) * d;
        c.xy[i * 2 + 1] = b.y + set * cellH + head + (Math.floor(j / a) + .5) * d;
        c.size[i] = d * .84;
        this.paint(c, i);
      }
      if (sets <= 8) for (let s = 0; s < sets; s++) label(`Set ${s + 1}`, b.x, b.y + s * cellH);
      return c;
    } },

  { slug: "router", shape: 0, plump: .95,
    ready: () => metric("router.calls") > 0,
    n: () => Math.min(200000, Math.round(metric("router.calls"))),
    paint(c, i) { tint(c, i, LAMP); },
    open(box, label) {
      const series = latest.series["router.calls"] ?? [], n = this.n(), b = inset(box, 30, 0, 34, 0);
      const t0 = series[0]?.[0] ?? 0, t1 = Math.max(t0 + 1, series.at(-1)?.[0] ?? 1);
      // The first reading only says how many jobs came earlier, so it gets a column of its own.
      const bins = Array(box.w < 500 ? 8 : 14).fill(0);
      let before = bins[0] = Math.min(n, Math.round(series[0]?.[1] ?? n));
      for (const [t, v] of series.slice(1)) {
        const now = Math.max(before, Math.min(n, Math.round(v)));
        bins[1 + Math.min(bins.length - 2, Math.floor((t - t0) / (t1 - t0) * (bins.length - 1)))] += now - before;
        before = now;
      }
      bins[bins.length - 1] += n - before;
      const { c, tops } = columns(bins, b, LAMP);
      const when = (t) => new Date(t * 1000).toLocaleString("en-GB", t1 - t0 < 172800
        ? { weekday: "short", hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short" });
      bins.forEach((v, i) => v && (i ? label(count(v), tops[i].x, tops[i].y - 26, "mid") : label(`${count(v)} earlier`, b.x, tops[0].y - 26)));
      if (t0) { label(when(t0), b.x + b.w / bins.length, b.y + b.h + 8); label(when(t1), b.x + b.w, b.y + b.h + 8, "end"); }
      return c;
    } },

  { slug: "lab", shape: 0, plump: .95,
    ready: () => metric("ohm.ms") > 0,
    n: () => Math.min(20000, Math.round(metric("ohm.ms"))),
    paint(c, i) { tint(c, i, SKY); },
    open(box, label) {
      const checks = (latest.series["ohm.ms"] ?? []).slice(box.w < 500 ? -16 : -32), b = inset(box, 30, 0, 34, 0);
      if (!checks.length) return cloud(0);
      const values = checks.map(([, v]) => Math.round(v)), { c, tops } = columns(values.map((v) => Math.min(8000, v)), b, SKY);
      const slow = values.indexOf(Math.max(...values));
      const when = (t) => new Date(t * 1000).toLocaleString("en-GB", { weekday: "short", hour: "numeric", minute: "2-digit" });
      label(`${count(values[slow])} ms`, Math.min(b.x + b.w - 34, Math.max(b.x + 34, tops[slow].x)), tops[slow].y - 26, "mid");
      label(when(checks[0][0]), b.x, b.y + b.h + 8);
      label(when(checks.at(-1)[0]), b.x + b.w, b.y + b.h + 8, "end");
      return c;
    } },

  { slug: "play", shape: 1, plump: 1,
    ready: () => metric("snake.games") != null,
    form(box) { return this.shown = numeral(this.text(), 0, box, snakes); },
    paint(c, i) { tint(c, i, this.shown.heads.has(i) ? LAMP : SKY); },
    open(box) {
      this.shown ?? this.form(rect(this.num));
      const c = cloud(this.shown.xy.length / 2);
      for (let i = 0; i < c.n; i++) { c.xy[i * 2] = box.x + box.w / 2; c.xy[i * 2 + 1] = box.y + box.h / 2; this.paint(c, i); }
      return c;
    } },

  { slug: "farside", shape: 0, plump: 1,  // 9,999 dots, one per Moon you can choose; they gather into one Moon
    ready: () => true,
    n: () => 9999,
    paint(c, i) { tint(c, i, [238, 236, 230]); },  // burnt white, the game's colour
    open(box) {
      const c = cloud(9999), b = inset(box, 4, 0, 4, 0);
      const R = Math.min(b.w, b.h) / 2, cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      const golden = Math.PI * (3 - Math.sqrt(5));  // even sunflower packing fills the disc
      for (let i = 0; i < c.n; i++) {
        const r = R * Math.sqrt((i + .5) / c.n), a = i * golden;
        c.xy[i * 2] = cx + r * Math.cos(a);
        c.xy[i * 2 + 1] = cy + r * Math.sin(a);
        c.size[i] = Math.max(2, R / 72);
        this.paint(c, i);
      }
      return c;
    } },

  { slug: "dashboard", shape: 2, plump: 1.02,
    ready: () => true,
    n: () => fees.size,
    paint(c, i) { tint(c, i, LAMP); },
    open(box) {
      const c = cloud(fees.size), cols = box.w > box.h ? 8 : 6, rows = Math.ceil(c.n / cols);
      const cell = Math.min(box.w / cols, box.h / rows), most = Math.max(...fees.values());
      const x0 = box.x + (box.w - cell * cols) / 2, y0 = box.y + (box.h - cell * rows) / 2;
      [...fees.values()].forEach((fee, i) => {
        c.xy[i * 2] = x0 + (i % cols + .5) * cell;
        c.xy[i * 2 + 1] = y0 + (Math.floor(i / cols) + .5) * cell;
        c.size[i] = Math.sqrt(fee / most) * cell * .94;
        this.paint(c, i);
      });
      return c;
    } },
];
for (const x of exhibits) {
  x.el ??= wall.querySelector(`[href="#${x.slug}"]`);
  x.num = x.el.querySelector(".num");
  x.text = () => x.num.textContent;
  x.form ??= (box) => numeral(x.text(), x.n(), box);
  x.page = document.getElementById(x.slug);
  x.name = x.page?.dataset.name;
}

function snakes(text, _, stretch) {  // one snake per stroke
  const { width, lines } = layout(text, stretch), xy = [], heads = new Set();
  for (const { d, x } of lines) {
    svgPath.setAttribute("d", d);
    const len = svgPath.getTotalLength(), n = Math.max(1, Math.floor(len / 13.5));
    for (let i = 0; i <= n; i++) { const p = svgPath.getPointAtLength(len * (i + .25) / (n + .5)); xy.push(x + p.x, p.y); }
    heads.add(xy.length / 2 - 1);
  }
  return { width, xy, pitch: 12, heads };
}

// ---------- drawing
const canvas = document.createElement("canvas");
canvas.id = "dots";
canvas.setAttribute("aria-hidden", "true");
const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: true });
let program, where = {};

// Each dot sets off at its own moment and swings slightly wide on the way.
const VERTEX = `#version 300 es
in vec3 a; in vec3 b; in vec4 ca; in vec4 cb;
uniform vec2 view; uniform float t, ratio, shift; uniform vec3 mouse;
out vec4 colour; out float size;
void main() {
  float r = fract(float(gl_VertexID % 4096) * .618034);
  float e = clamp(t * 1.4 - r * .4, 0., 1.);
  e = e < .5 ? 4. * e * e * e : 1. - pow(2. - 2. * e, 3.) / 2.;
  vec2 from = a.xy + vec2(0., shift), d = b.xy - from;
  vec2 p = from + d * e + vec2(-d.y, d.x) * sin(e * 3.14159) * (r - .5) * .22;
  vec2 m = p - mouse.xy; float l = length(m);
  p += m / max(l, .01) * max(0., 64. - l) * .55 * mouse.z;
  size = mix(a.z, b.z, e) * ratio;
  colour = mix(ca, cb, e);
  colour.a *= min(1., size * size);   // under a pixel: fade rather than vanish
  gl_PointSize = size <= 0. ? 0. : max(1., size);
  gl_Position = size <= 0. ? vec4(2.) : vec4(p.x / view.x * 2. - 1., 1. - p.y / view.y * 2., 0., 1.);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec4 colour; in float size; uniform int shape; uniform float ratio; out vec4 o;
void main() {
  float d = length(gl_PointCoord - .5) * size, r = size * .5, k = 1.;
  if (shape != 1 && size > 3.5) k = clamp(r - d + .5, 0., 1.);
  if (shape == 2) k *= clamp(d - r + max(1.6, min(2.5, size * .09 / ratio)) * ratio + .5, 0., 1.);
  o = vec4(colour.rgb, 1.) * colour.a * k;
}`;

function build() {
  program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program) || "shader");
  gl.useProgram(program);
  for (const u of ["view", "t", "ratio", "shift", "mouse", "shape"]) where[u] = gl.getUniformLocation(program, u);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  for (const x of exhibits) {
    x.vao = gl.createVertexArray();
    gl.bindVertexArray(x.vao);
    x.buffers = [["a", 3, gl.FLOAT], ["b", 3, gl.FLOAT], ["ca", 4, gl.UNSIGNED_BYTE], ["cb", 4, gl.UNSIGNED_BYTE]].map(([name, n, type]) => {
      const buffer = gl.createBuffer(), at = gl.getAttribLocation(program, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, n, type, type !== gl.FLOAT, 0, 0);
      return buffer;
    });
  }
}

let t = 1, began = 0, frame = 0, shift = 0, ratio = 1, width = 0, height = 0;
const mouse = { x: 0, y: 0, push: 0, on: false };

// Where a dot is right now, so a change of mind mid-flight carries on from there.
function current(x) {
  if (t >= 1 || !x.from) return x.to;
  const c = cloud(x.n_), { from: a, to: b } = x;
  for (let i = 0; i < c.n; i++) {
    const r = (i % 4096) * .618034 % 1;
    let e = Math.min(1, Math.max(0, t * 1.4 - r * .4));
    e = e < .5 ? 4 * e ** 3 : 1 - (2 - 2 * e) ** 3 / 2;
    const ax = a.xy[i * 2], ay = a.xy[i * 2 + 1] + shift, dx = b.xy[i * 2] - ax, dy = b.xy[i * 2 + 1] - ay;
    const w = Math.sin(e * Math.PI) * (r - .5) * .22;
    c.xy[i * 2] = ax + dx * e - dy * w;
    c.xy[i * 2 + 1] = ay + dy * e + dx * w;
    c.size[i] = a.size[i] + (b.size[i] - a.size[i]) * e;
    for (let k = 0; k < 4; k++) c.rgb[i * 4 + k] = a.rgb[i * 4 + k] + (b.rgb[i * 4 + k] - a.rgb[i * 4 + k]) * e;
  }
  return c;
}
// When the count changes, extra dots grow out of (or shrink into) the ones that stay.
function stretch(c, n) {
  if (c.n === n || !c.n) return c.n ? c : cloud(n);
  const out = cloud(n);
  for (let i = 0; i < n; i++) {
    const j = i < c.n ? i : i % c.n;
    out.xy[i * 2] = c.xy[j * 2]; out.xy[i * 2 + 1] = c.xy[j * 2 + 1];
    out.size[i] = i < c.n ? c.size[i] : 0;
    out.rgb.set(c.rgb.subarray(j * 4, j * 4 + 4), i * 4);
  }
  return out;
}
function upload(x) {
  const triple = (c) => {
    const out = new Float32Array(c.n * 3);
    for (let i = 0; i < c.n; i++) { out[i * 3] = c.xy[i * 2]; out[i * 3 + 1] = c.xy[i * 2 + 1]; out[i * 3 + 2] = c.size[i]; }
    return out;
  };
  [triple(x.from), triple(x.to), x.from.rgb, x.to.rgb].forEach((data, i) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, x.buffers[i]);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  });
}

function paint() {
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(where.view, width, height);
  gl.uniform1f(where.t, t);
  gl.uniform1f(where.ratio, ratio);
  gl.uniform1f(where.shift, shift);
  gl.uniform3f(where.mouse, mouse.x, mouse.y, mouse.push);
  for (const x of exhibits) {
    if (!x.to) continue;
    gl.uniform1i(where.shape, x.shape);
    gl.bindVertexArray(x.vao);
    gl.drawArrays(gl.POINTS, 0, x.n_);
  }
}
const TIME = 1150;
function step(now) {
  frame = 0;
  t = Math.min(1, (now - began) / TIME);
  const goal = mouse.on ? 1 : 0;
  mouse.push += (goal - mouse.push) * .18;
  if (Math.abs(goal - mouse.push) < .01) mouse.push = goal;
  paint();
  if (t < 1 || mouse.push !== goal) wake();
}
function wake() { frame ||= requestAnimationFrame(step); }

// ---------- layout
function rect(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
}
function labels(page) {
  const figure = page.querySelector(".figure"), home = rect(figure);
  figure.querySelectorAll(".mark").forEach((m) => m.remove());
  return (text, x, y, side = "") => {
    const m = document.createElement("span");
    m.className = "mark " + side;
    m.textContent = text;
    m.style.left = x - home.x + "px";
    m.style.top = y - home.y + "px";
    figure.append(m);
  };
}

let open = null;
function standing(x) {
  const box = rect(x.num), shape = x.form(box);
  return place(shape, shape.xy.length / 2, box, x.paint.bind(x), x.plump);
}
function arrange(move, scrolled = 0) {
  if (!root.classList.contains("dots") || root.clientWidth < 200) return;  // minimised or not laid out yet
  move &&= !calm.matches && !document.hidden;
  const figure = open?.page.querySelector(".figure");
  const w = root.clientWidth, h = Math.ceil(Math.max(rect(wall).y + rect(wall).h, figure ? rect(figure).y + rect(figure).h : 0)) + 8;
  const before = exhibits.map((x) => x.to && current(x));
  if (w !== width || h !== height || ratio !== Math.min(3, devicePixelRatio || 1)) {
    width = w; height = h; ratio = Math.min(3, devicePixelRatio || 1);
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    ratio = Math.min(ratio, most / width, most / height);
    canvas.width = width * ratio; canvas.height = height * ratio;
    canvas.style.width = width + "px"; canvas.style.height = height + "px";
  }
  exhibits.forEach((x, i) => {
    if (!x.ready()) return;
    const to = x === open ? x.open(rect(figure), labels(x.page)) : standing(x);
    const from = move && before[i] || to;
    x.n_ = Math.max(from.n, to.n);
    x.from = stretch(from, x.n_);
    x.to = stretch(to, x.n_);
    upload(x);
    x.el.classList.add("drawn");
  });
  if (figure?.hasAttribute("aria-label")) {  // say what the labels say
    const said = [...figure.querySelectorAll(".mark")].map((m) => m.textContent).join(", ");
    figure.dataset.about ??= figure.getAttribute("aria-label");
    figure.setAttribute("aria-label", figure.dataset.about + (said && `: ${said}`));
  }
  if (move) {
    t = 0; shift = scrolled; began = performance.now(); wake();
  } else { t = 1; shift = 0; }
  paint();
}

// ---------- opening and closing
const links = [...wall.querySelectorAll("a")];
const title = document.title;
let wallScroll = 0, clickedAt = null;
const seen = (() => { try { return JSON.parse(localStorage.getItem("opened")) ?? {}; } catch { return {}; } })();

function when(ms) {
  const day = (d) => new Date(d).setHours(0, 0, 0, 0), days = Math.round((day(Date.now()) - day(ms)) / 864e5);
  if (Date.now() - ms < 36e5) return "just now";
  return days < 1 ? "earlier today" : days < 2 ? "yesterday"
    : days < 7 ? "on " + new Date(ms).toLocaleDateString("en-GB", { weekday: "long" })
    : "on " + new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long" });
}
function remember() {
  const known = exhibits.filter((x) => x.page && Number.isFinite(seen[x.slug])).sort((a, b) => seen[b.slug] - seen[a.slug]);
  const line = $("#return"), [last] = known;
  line.hidden = !last;
  if (!last) return;
  const a = document.createElement("a");
  a.href = "#" + last.slug;
  a.textContent = last.name;
  line.replaceChildren("Last time you opened ", a, `, ${when(seen[last.slug])}. `,
    known.length === links.length ? "That’s all of them seen." : `You’ve seen ${known.length} of ${links.length}.`);
}

function go(first) {
  const next = exhibits.find((x) => x.page && "#" + x.slug === location.hash) ?? null;
  if (!first && next === open) return;
  const was = clickedAt ?? scrollY, left = open;
  clickedAt = null;
  if (!left && !first) wallScroll = was;
  open = next;
  for (const x of exhibits) if (x.page) x.page.hidden = x !== open;
  body.classList.toggle("open", !!open);
  for (const a of links) a.toggleAttribute("aria-current", open?.el === a);
  open?.el.setAttribute("aria-current", "page");
  if (open) { seen[open.slug] = Date.now(); try { localStorage.setItem("opened", JSON.stringify(seen)); } catch { /* Not remembered. */ } }
  remember();
  const heading = open?.page.querySelector("h2");
  document.title = heading ? `${heading.textContent}, Gokulan Vigneswaran` : title;
  if (!first || open) scrollTo({ top: open ? 0 : wallScroll, behavior: "instant" });
  mouse.on = false; mouse.push = 0;
  arrange(!first, scrollY - was);
  if (!first) heading ? heading.focus({ preventScroll: true }) : left?.el.focus({ preventScroll: true });
}
addEventListener("hashchange", () => go(false));
document.addEventListener("click", (e) => { if (e.target.closest('a[href*="#"]')) clickedAt = scrollY; }, true);
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && open && !e.defaultPrevented) { clickedAt = scrollY; location.hash = "work"; }
});

// ---------- handling the dots
if (gl) {
  wall.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || open || calm.matches) return;
    mouse.x = e.pageX; mouse.y = e.pageY; mouse.on = true;
    wake();
  });
  wall.addEventListener("pointerleave", () => { mouse.on = false; if (mouse.push) wake(); });
}

function verdict() {
  $("#cut").textContent = $("#threshold").value;
  if (!flows) return;
  const [caught, attacks, passed] = exhibits[0].sort(), all = exhibits[0].n();
  $("#verdict").textContent = `It gets ${((caught + passed - attacks) / all * 100).toFixed(1)}% right, misses ${count(attacks - caught)} attacks and raises ${count(all - passed)} false alarms.`;
}
$("#threshold").addEventListener("input", () => { verdict(); if (flows) arrange(true); });
$("#lift").addEventListener("input", (e) => {
  const { rows, errors } = parse("squat " + e.target.value), [row] = rows;
  const say = $("#lifted");
  if (errors.length || rows.length !== 1) { say.textContent = "Write it like 80kg*12*3 or 80kg x 12 x 3."; return; }
  if (row.volume > 60000 || row.reps > 60 || row.sets > 20) { say.textContent = `${count(row.volume)} kg lifted. Too many dots to draw, and possibly a lie.`; return; }
  lift = row;
  say.textContent = `${count(row.volume)} kg lifted.`;
  arrange(true);
});

function findSale(e) {
  const x = exhibits.find((x) => x.slug === "perth");
  if (open !== x || !x.to) return;
  let best = -1, near = 18 ** 2;
  for (let i = 0; i < sales.length; i++) {
    const d = (x.to.xy[i * 2] - e.pageX) ** 2 + (x.to.xy[i * 2 + 1] - e.pageY) ** 2;
    if (d < near) { near = d; best = i; }
  }
  if (best < 0) return;
  const [, , floor, , beds, baths, built, price] = sales[best].row, figure = x.page.querySelector(".figure"), home = rect(figure);
  $("#sale").textContent = `A$${count(price)}. ${beds} bedrooms, ${baths} ${baths === 1 ? "bathroom" : "bathrooms"}, ${floor} m², built ${built}.`;
  const pin = figure.querySelector(".pin") ?? figure.appendChild(Object.assign(document.createElement("i"), { className: "pin" }));
  pin.style.left = x.to.xy[best * 2] - home.x + "px";
  pin.style.top = x.to.xy[best * 2 + 1] - home.y + "px";
}
for (const type of ["pointermove", "pointerdown"]) $("#perth .figure").addEventListener(type, findSale);

// ---------- start
if (gl) {
  try { build(); body.prepend(canvas); root.classList.add("dots"); } catch (e) { console.warn("Plain numerals:", e.message); }
  canvas.addEventListener("webglcontextlost", () => { canvas.remove(); root.classList.remove("dots"); });
}
const drawing = () => root.classList.contains("dots");
const redraw = () => { if (drawing()) arrange(false); };
history.scrollRestoration = "manual";
root.classList.add("js");
go(true);
let resized = 0;
addEventListener("resize", () => { resized ||= requestAnimationFrame(() => { resized = 0; redraw(); }); });

let shown = "";
document.addEventListener("metrics", () => {
  const key = ["router.calls", "ohm.ms", "snake.games"].map(metric).join();
  if (key !== shown) { shown = key; redraw(); }
});
if (latest) document.dispatchEvent(new Event("metrics"));

const settle = (load) => load.then(redraw, (e) => console.warn("A numeral stays as text:", e.message));
settle(json("/projects/intrusion/model.json").then((m) => { flows = m.test; verdict(); }));
settle(Promise.all([fetch("/projects/perth/sales.bin").then((r) => r.arrayBuffer()), json("/projects/perth/meta.json")]).then(([bin, meta]) => {
  const list = decode(bin, meta).sort((a, b) => a.row[1] - b.row[1]);
  const ranks = list.map((s) => s.row[7]).sort((a, b) => a - b);
  for (const s of list) {
    let lo = 0, hi = ranks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ranks[m] < s.row[7]) lo = m + 1; else hi = m; }
    const q = lo / ranks.length;
    s.rgb = q < .6 ? mix(STEEL, SKY, q / .6) : mix(SKY, LAMP, (q - .6) / .4);
  }
  sales = list;
}));
settle(json("/projects/f1/data/wall.json").then((seasons) => {
  grid = { seasons, marks: seasons.map(([, m]) => m).join(""), total: seasons.reduce((n, [, m]) => n + m.length, 0) };
}));
settle(json("/projects/overhead/data/wall.json").then((years) => {
  // Orbital launches at the bottom of each year's column, so the lit part grows like the space age did.
  const lit = new Uint8Array(years.reduce((n, [, o, x]) => n + o + x, 0));
  let k = 0;
  for (const [, o, x] of years) { lit.fill(1, k, k + o); k += o + x; }
  sky = { years, lit, total: lit.length };
  // The numeral must say how many dots there are, and the daily job adds launches.
  const num = document.querySelector(".item.overhead .num");
  if (num) num.textContent = sky.total.toLocaleString("en-GB");
}));
const picture = new Image();
picture.src = "/assets/img/me-dots.png";
settle(picture.decode().then(() => {
  const cols = picture.width, rows = picture.height, c = document.createElement("canvas"), ctx = c.getContext("2d");
  c.width = cols; c.height = rows;
  ctx.drawImage(picture, 0, 0);
  const px = ctx.getImageData(0, 0, cols, rows).data, rgb = new Uint8Array(cols * rows * 4);
  for (let i = 0; i < cols * rows; i++) rgb.set(px.subarray((i % rows * cols + Math.floor(i / rows)) * 4, (i % rows * cols + Math.floor(i / rows)) * 4 + 4), i * 4);
  photo = { cols, rows, n: cols * rows, rgb };
}));
