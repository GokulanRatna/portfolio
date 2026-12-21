import { load } from "./engine.js";
import { globe } from "./globe.js";
import { beyond } from "./beyond.js";
import { stars } from "./stars.js";
import { planner } from "./planner.js";
import { MOMENTS } from "./moments.js";
import { fromMs, stamp, pile, countTo, DAY } from "./time.js";

const $ = (s) => document.querySelector(s);
const num = (n) => n.toLocaleString("en-GB");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const KIND = ["orbital launch", "deep-space launch", "science or sounding rocket", "missile test", "suborbital flight"];
const TYPE = ["satellite or probe", "rocket stage", "debris", "other piece"];

let eng, view, stack, launchT, t, end, playing = false, speed = 3600, names = null;
let crew = null, deep = null, far = null, mode = "earth";

async function main() {
  const status = $("#status");
  status.hidden = false; status.textContent = "Loading 76,000 launches and 70,000 orbits…";
  let coast;
  try {
    [eng, coast] = await Promise.all([load(), fetch("geo/land-110m.geojson").then((r) => r.json())]);
  } catch (e) {
    status.textContent = "The data didn't load. Reload the page to try again."; console.error(e); return;
  }
  const rings = coast.features.flatMap((f) => (f.geometry.type === "Polygon" ? f.geometry.coordinates : f.geometry.coordinates.flat()));
  const types = new Float32Array(eng.nObjects);
  for (let i = 0; i < eng.nObjects; i++) types[i] = eng.objects[i * 10 + 6];
  try { view = globe($("#globe"), { types, coast: rings }); }
  catch { status.textContent = "This browser can't draw 3D, so the globe is off. The timeline still works."; }
  if (view) status.hidden = true;

  // Launch times and per-year counts by kind, for the pile and the "so far" count.
  const L = eng.launches, n = L.length / 12;
  launchT = new Float64Array(n);
  const perYear = new Map();
  for (let i = 0; i < n; i++) {
    const tt = L[i * 12] * DAY + L[i * 12 + 1]; launchT[i] = tt;
    const y = new Date(Date.UTC(1942, 0, 1) + tt * 1000).getUTCFullYear(), k = L[i * 12 + 7];
    const c = perYear.get(y) ?? perYear.set(y, { total: 0, orb: 0, mis: 0, sci: 0 }).get(y);
    c.total++; if (k <= 1) c.orb++; else if (k === 3) c.mis++; else c.sci++;
  }
  $("#total-launches").textContent = num(n);
  $("#total-objects").textContent = num(eng.nObjects);

  // The trip planner needs the Lambert exports; older builds of the core simply leave the section hidden.
  if (eng.core.exports.porkchop) {
    $("#trip").hidden = false;
    $("#trip-form").elements.start.value = new Date().toISOString().slice(0, 10);
    planner(eng.core, { chart: $("#porkchop"), orbit: $("#transfer"), says: $("#trip-says"), form: $("#trip-form"), fly: $("#fly") });
  }

  end = fromMs(Date.now());
  t = end - DAY;   // open on the last day, played up to now
  rail(perYear);
  controls();
  if (!still.matches) setPlaying(true);
  tick(performance.now());
  requestAnimationFrame(loop);
  // Optional data comes last and can't block anything above; the star map starts once the probe file is in (or given up on).
  extras().then(() => {
    if (eng.core.exports.porkchop && eng.core.exports.torch_distance) {
      $("#stars").hidden = false;
      try { stars(eng.core, deep, { map: $("#starmap"), form: $("#star-form"), says: $("#star-says"), probes: $("#leaving") }); }
      catch (e) { console.error("star map", e); }
    }
  });
}

// ---- people in space and the probes beyond Earth (optional files: the page works without them) ------------------
const optional = async (url, kind, ms = 10000) => {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? await r[kind]() : null; }
  catch { return null; }
  finally { clearTimeout(timer); }
};
const floats = (buf, stride) => (buf && buf.byteLength > 0 && buf.byteLength % (stride * 4) === 0 ? new Float32Array(buf) : null);
async function extras() {
  // Each dataset loads on its own and is shown as soon as it arrives; none can hold up the page.
  const people = Promise.all([optional("data/people.f32", "arrayBuffer"), optional("data/people.json", "json")]).then(([f, j]) => {
    const rows = floats(f, 6);
    if (rows && j) { crew = { rows, ...j }; $("#people-box").hidden = false; tick(); }
  }).catch((e) => console.error("people data", e));
  const probes = Promise.all([optional("data/deep.f32", "arrayBuffer"), optional("data/deep.json", "json")]).then(([f, j]) => {
    const rows = floats(f, 5);
    if (rows && j) {
      deep = { rows, bodies: j };
      far = beyond($("#beyond"), deep.rows, deep.bodies);
      $("#tab-beyond").hidden = false;
    }
  }).catch((e) => console.error("probe data", e));
  return Promise.all([people, probes]);
}
function setMode(m) {
  mode = m;
  $("#tab-earth").setAttribute("aria-selected", String(m === "earth")); $("#tab-beyond").setAttribute("aria-selected", String(m === "beyond"));
  $("#globe").hidden = m !== "earth"; $("#beyond").hidden = m !== "beyond";
  if (m === "beyond" && speed < 86400) setSpeed(2592000);   // probes need months per second to be seen moving
  tick();
}
/** Who was in space at t: [{name, ship}] from the ride list. */
function aboard(time) {
  if (!crew) return [];
  const r = crew.rows, out = [];
  for (let i = 0; i < r.length / 6; i++) {
    const s = r[i * 6] * DAY + r[i * 6 + 1];
    if (s > time) break;   // rows are sorted by start
    const e = Number.isFinite(r[i * 6 + 2]) ? r[i * 6 + 2] * DAY + r[i * 6 + 3] : Infinity;
    const ship = crew.rides[i]?.[1] ?? "";
    if (time < e) out.push({ name: crew.people[r[i * 6 + 4]]?.[0] ?? "someone", ship: { TG: "Tiangong", ISS: "the ISS" }[ship] ?? ship });
  }
  return out;
}

// ---- the pile ------------------------------------------------------------------------------------------------
function rail(perYear) {
  const el = $(".rail"), canvas = $("#pile"), grip = $("#grip");
  const draw = () => {
    const h = el.clientHeight, w = el.clientWidth, dpr = Math.min(devicePixelRatio, 2);
    canvas.width = w * dpr; canvas.height = h * dpr;
    const g = canvas.getContext("2d"); g.scale(dpr, dpr);
    stack = pile(perYear, 1942, end, h);
    const gutter = w < 160 ? 34 : 54, span = w - gutter;
    const colours = { orb: css("--pink"), mis: css("--mis"), sci: css("--sci") };
    for (const s of stack.slabs) {
      const hh = s.y1 - s.y0, tot = s.total || 1;
      let x = gutter;
      for (const k of ["orb", "mis", "sci"]) {
        const ww = (s[k] ?? 0) / tot * span;
        g.fillStyle = colours[k]; g.fillRect(x, s.y0, ww, hh); x += ww;
      }
      g.fillStyle = css("--board"); g.fillRect(gutter, s.y1 - 1, span, 1);
      const decade = s.year % 10 === 0;
      if (decade || (hh >= 13 && s.year % 5 === 0)) {
        g.fillStyle = css("--ink");
        g.font = `${decade ? 900 : 500} ${decade ? 15 : 12}px Archivo`;
        g.fontStretch = decade ? "expanded" : "condensed";
        g.fillText(gutter > 40 ? String(s.year) : `'${String(s.year).slice(2)}`, 4, Math.max(s.y0 + 12, 12));
      }
    }
    // Moments: a tick at the true time, the caption nudged down so captions never overlap.
    const list = $("#moments"); list.replaceChildren();
    let floor = -Infinity;
    for (const m of MOMENTS) {
      const mt = fromMs(Date.parse(m.at)), y = stack.tToY(mt), at = Math.max(y, floor + 30);
      floor = at;
      g.fillStyle = css("--ink"); g.fillRect(gutter - 8, y - 1, 8, 2);
      const li = document.createElement("li"); li.style.top = `${at}px`;
      const b = document.createElement("button"); b.type = "button"; b.textContent = m.say;
      b.setAttribute("aria-label", `${m.say}: ${m.who}, ${stamp(mt).date}`);
      b.addEventListener("click", (e) => { e.stopPropagation(); jump(mt - 600, 60); });
      li.append(b); list.append(li);
    }
    // The same moments as a plain list (shown on phones, where captions would bury the pile).
    $("#jumps").replaceChildren(...MOMENTS.map((m) => {
      const mt = fromMs(Date.parse(m.at)), li = document.createElement("li"), b = document.createElement("button");
      b.type = "button"; b.append(Object.assign(document.createElement("b"), { textContent: stamp(mt).date.slice(0, 4) }), ` ${m.say}`);
      b.addEventListener("click", () => { jump(mt - 600, 60); $(".globe").scrollIntoView({ behavior: still.matches ? "auto" : "smooth", block: "center" }); });
      li.append(b); return li;
    }));
    place();
  };
  const place = () => {
    const y = stack.tToY(t);
    grip.style.top = `${y}px`;
    $("#grip-year").textContent = new Date(Date.UTC(1942, 0, 1) + t * 1000).getUTCFullYear();
    grip.setAttribute("aria-valuenow", $("#grip-year").textContent);
    grip.setAttribute("aria-valuetext", `${stamp(t).date}, ${stamp(t).clock} UTC`);
  };
  rail.place = place;
  draw();
  new ResizeObserver(draw).observe(el);
  document.fonts?.ready.then(draw);

  let dragging = false;
  const fromY = (e) => { const r = el.getBoundingClientRect(); t = stack.yToT(e.clientY - r.top); tick(); };
  el.addEventListener("pointerdown", (e) => { if (e.target.closest("button")) return; dragging = true; el.setPointerCapture(e.pointerId); setPlaying(false); fromY(e); grip.focus({ preventScroll: true }); });
  el.addEventListener("pointermove", (e) => { if (dragging) fromY(e); });
  el.addEventListener("pointerup", () => { dragging = false; });
  grip.addEventListener("keydown", (e) => {
    const step = { ArrowUp: -DAY, ArrowDown: DAY, PageUp: -365.25 * DAY, PageDown: 365.25 * DAY }[e.key];
    if (e.key === "Home") t = stack.slabs[0].t0; else if (e.key === "End") t = end;
    else if (step) t = Math.min(Math.max(t + (e.shiftKey ? step / 24 : step), stack.slabs[0].t0), end);
    else return;
    e.preventDefault(); setPlaying(false); tick();
  });
}

// ---- playback ------------------------------------------------------------------------------------------------
function controls() {
  $("#play").addEventListener("click", () => setPlaying(!playing));
  for (const b of document.querySelectorAll(".speeds button")) b.addEventListener("click", () => setSpeed(+b.dataset.speed));
  $("#today").addEventListener("click", () => { end = fromMs(Date.now()); jump(end, 60); });
  $("#tab-earth").addEventListener("click", () => setMode("earth"));
  $("#tab-beyond").addEventListener("click", () => setMode("beyond"));
  $("#beyond").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect(), hit = far?.pick(e.clientX - r.left, e.clientY - r.top);
    if (!hit) return;
    const box = $("#picked"), h = document.createElement("h2"), p = document.createElement("p");
    h.textContent = hit.b.name;
    p.textContent = `${hit.b.say ? hit.b.say + " " : ""}${num(Math.round(hit.au * 10) / 10)} AU from the Sun on ${stamp(t).date}${hit.ended ? ", where its published track ends" : ""}. Position from NASA JPL Horizons.`;
    box.replaceChildren(h, p); box.hidden = false;
  });
  $("#globe").addEventListener("click", (e) => {
    if (!view) return;
    const r = e.currentTarget.getBoundingClientRect(), hit = view.pick(e.clientX - r.left, e.clientY - r.top);
    if (hit) pick(hit);
  });
}
function setSpeed(s) {
  speed = s;
  for (const b of document.querySelectorAll(".speeds button")) b.setAttribute("aria-checked", String(+b.dataset.speed === s));
}
function setPlaying(on) {
  playing = on;
  $("#play").textContent = on ? "Pause" : "Play"; $("#play").setAttribute("aria-pressed", String(on));
}
function jump(to, s) { t = Math.min(to, end); setSpeed(s); setPlaying(!still.matches); tick(); }

let lastFrame = performance.now();
function loop(now) {
  const dt = Math.min((now - lastFrame) / 1000, 0.1); lastFrame = now;
  if (playing) {
    t += dt * speed;
    if (t >= end) { t = end; end = fromMs(Date.now()); if (speed > 60) setSpeed(60); }
    tick();
  }
  view?.frame();
  requestAnimationFrame(loop);
}

function tick() {
  const s = eng.step(t);
  view?.show(s, (i) => eng.trail(i));
  const st = stamp(t);
  $("#date").textContent = st.date; $("#clock").textContent = st.clock;
  $("#n-up").textContent = num(s.up); $("#n-air").textContent = num(s.flights.length / 8);
  $("#n-sofar").textContent = num(countTo(launchT, t));
  rail.place?.();
  if (crew) {
    const up = aboard(t), ships = new Map();
    for (const p of up) ships.set(p.ship, [...(ships.get(p.ship) ?? []), p.name]);
    $("#n-people").textContent = num(up.length);
    const who = [...ships].map(([s, n]) => `${n.join(", ")}${s ? ` on ${s}` : ""}`).join("; ");
    if ($("#who").textContent !== who) $("#who").textContent = who;
  }
  if (mode === "beyond") far?.draw(t);
  // Say the nearest moment, in plain words, for a week either side of it.
  const near = MOMENTS.find((m) => Math.abs(fromMs(Date.parse(m.at)) - t) < 7 * DAY);
  const said = $("#said");
  if (near?.say !== said.dataset.say) {
    said.dataset.say = near?.say ?? "";
    said.replaceChildren(...(near ? [Object.assign(document.createElement("b"), { textContent: near.say }), document.createTextNode(`. ${near.who}.`)] : []));
  }
}

// ---- reading an entry ----------------------------------------------------------------------------------------
async function pick(hit) {
  const box = $("#picked");
  names ??= await Promise.all([fetch("data/objects.json").then((r) => r.json()), fetch("data/launches.json").then((r) => r.json())]).catch(() => [[], []]);
  const [objNames, launchNames] = names;
  const parts = [];
  if (hit.kind === "flight") {
    const i = hit.launch, L = eng.launches, row = launchNames[L[i * 12 + 11]] ?? [];
    const [tag, vehicle, mission, site, state] = row;
    const outcome = ["worked", "failed", "outcome not known"][L[i * 12 + 8]] ?? "";
    parts.push(["h2", mission && mission !== "-" ? mission : vehicle ?? "A launch"],
      ["p", `${KIND[L[i * 12 + 7]] ?? "launch"} on a ${vehicle ?? "rocket"} from ${site ?? "an unlogged site"}${state ? ` (${state})` : ""}. It ${outcome}.`],
      ["p", Number.isFinite(L[i * 12 + 4]) ? `Logged peak height ${num(Math.round(L[i * 12 + 4]))} km.` : "Peak height not logged, so the arc is estimated."],
      ["p.ledger", `${tag ?? ""} · ${stamp(L[i * 12] * DAY + L[i * 12 + 1]).date}`]);
  } else {
    const i = hit.row, O = eng.objects, row = objNames[O[i * 10 + 9]] ?? [];
    const [jcat, name, owner] = row, flag = eng.step(t).positions[i * 4 + 3];
    const up = stamp(O[i * 10] * DAY + O[i * 10 + 1]).date, down = Number.isFinite(O[i * 10 + 2]) ? stamp(O[i * 10 + 2] * DAY).date : null;
    const exact = flag === 2 ? eng.exact(i, t) : null;
    parts.push(["h2", name || `A piece of ${TYPE[O[i * 10 + 6]] ?? "hardware"}`],
      ["p", `${TYPE[O[i * 10 + 6]] ?? "object"}${owner ? `, ${owner}` : ""}. Up ${up}${down ? `, came down or left orbit ${down}` : ", still up"}.`],
      ["p", `Orbit ${num(Math.round(O[i * 10 + 3]))} to ${num(Math.round(O[i * 10 + 4]))} km high, tilted ${O[i * 10 + 5].toFixed(1)}°.`],
      ["p", flag === 2 ? `Placed from its published orbital elements.${exact ? ` Exact SGP4 position: ${where(exact)}.` : ""}` : "Its height and tilt are real; its place around the orbit is a guess."],
      ["p.ledger", `${jcat ?? ""}${Number.isFinite(O[i * 10 + 7]) ? ` · NORAD ${O[i * 10 + 7]}` : ""}`]);
  }
  box.replaceChildren(...parts.map(([tag, text]) => { const [n, c] = tag.split("."); const e = document.createElement(n); if (c) e.className = c; e.textContent = text; return e; }));
  box.hidden = false;
}
function where([x, y, z]) {
  const r = Math.hypot(x, y, z), lat = Math.asin(y / r) * 180 / Math.PI, lon = Math.atan2(-z, x) * 180 / Math.PI;
  return `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? "E" : "W"}, ${num(Math.round((r - 1) * 6378.137))} km up`;
}

main();
