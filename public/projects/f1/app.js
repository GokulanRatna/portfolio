import { at, subtitles, sentence, clock, rank, n, gap } from "./logic.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const json = (url) => fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: ${r.status}`))));
const day = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const status = (t) => { $("#status").textContent = t; $("#status").hidden = !t; };

let index, replays = [], seasons = new Map(), view = null, replay = null, timer = 0, t = 0, beeped = false;
const SPEED = 4;   // the last three minutes play in 45 seconds

async function season(y) {
  if (!seasons.has(y)) seasons.set(y, json(`data/history/${y}.json`).catch((e) => { seasons.delete(y); throw e; }));
  return seasons.get(y);
}

async function start() {
  const [hist, reps, ins] = await Promise.allSettled([json("data/history/index.json"), json("data/replays/index.json"), json("data/insights.json")]);
  if (hist.status !== "fulfilled") { status("The race history didn't load. Try again later."); return; }
  index = hist.value; replays = reps.status === "fulfilled" ? reps.value : [];
  $("#count").textContent = n(index.seasons.reduce((s, x) => s + x.races, 0));
  const years = index.seasons.map((s) => s.y).sort((a, b) => b - a);
  $("#year").replaceChildren(...years.map((y) => el("option", { value: y, textContent: y })));
  $("#year").addEventListener("change", () => pickYear(+$("#year").value));
  $("#race").addEventListener("change", () => pickRace(+$("#year").value, +$("#race").value));
  if (ins.status === "fulfilled") findings(ins.value);
  table();
  status("");
  $("#board").hidden = false;
  const first = (ins.status === "fulfilled" && ins.value.featured) || (replays.at(-1) && { year: replays.at(-1).year, round: replays.at(-1).round });
  await pickYear(first ? first.year : years[0], first?.round);
}

let yearPick = 0;

async function pickYear(y, round) {
  $("#year").value = y;
  const mine = ++yearPick;
  let s;
  try { s = await season(y); } catch { if (mine === yearPick) status(`The ${y} season didn't load. Choose it again to retry.`); return; }
  if (mine !== yearPick) return;
  $("#race").replaceChildren(...s.races.map((r) => el("option", { value: r.r, textContent: `${r.r}. ${r.name.replace(" Grand Prix", " GP")}` })));
  const r = round ?? (replays.filter((x) => x.year === y).at(-1)?.round ?? s.races.at(-1).r);
  $("#race").value = r;
  await pickRace(y, r);
}

let chosen = 0;   // each pick gets a number; a slow answer for an older pick is thrown away

async function pickRace(y, r) {
  stop();
  const mine = ++chosen;
  let s, next;
  try {
    s = await season(y);
    const entry = replays.find((x) => x.year === y && x.round === r);
    next = entry?.file ? await json(`data/replays/${entry.file}`).catch(() => null) : null;
    if (entry && !entry.file) next = { track: [], replay: { cars: [] } };   // position data never published
  } catch {
    if (mine === chosen) status(`The ${y} season didn't load. Choose it again to retry.`);
    return;
  }
  if (mine !== chosen) return;
  status("");
  const race = s.races.find((x) => x.r === r);
  replay = next;
  const partial = replay && (replay.track.length < 100 || !replay.replay.cars.length);
  if (partial) replay = null;
  const colours = new Map((replay?.replay.cars ?? []).map((c) => [c.code, c.colour]));
  results(s, race, colours);
  standings(s, r, colours);
  stage(y, race, partial);
}

function results(s, race, colours) {
  const leaderLaps = race.res[0]?.[4];
  const rows = race.res.map(([pos, d, c, grid, laps, how, pts], i) => {
    how = i === 0 ? how : gap(how, laps, leaderLaps);
    const [name, code] = s.drivers[d] ?? [d, null];
    const li = el("li", { className: (i === 0 ? "lead " : "") + (/^\d|^\+/.test(how ?? "") || i === 0 ? "" : "out") },
      el("span", { textContent: pos ?? "–" }), el("i", { style: `background:${colours.get(code) ?? "#c8ccd6"}` }),
      el("b", { textContent: name, title: s.teams[c] ?? "" }),
      el("span", { className: "gap", textContent: how ?? "" }));
    return li;
  });
  $("#results").replaceChildren(...rows);
}

function standings(s, r, colours) {
  const ids = Object.keys(s.progress ?? {});
  let table;
  if (ids.length && !(r === s.races.at(-1).r && s.standings?.length)) {
    table = ids.map((id) => [id, s.progress[id][r - 1] ?? 0]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    $("#champ-h").textContent = r === s.races.length ? `Championship, final` : `Championship after round ${r}`;
    $("#champnote").textContent = s.progressNote ? "Points as scored. That season only counted each driver's best results, so the official table differs." : "";
  } else {
    table = (s.standings ?? []).slice(0, 10).map(([id, , pts]) => [id, pts]);
    $("#champ-h").textContent = "Championship, final"; $("#champnote").textContent = "The official final table.";
  }
  $("#standings").replaceChildren(...table.map(([id, pts], i) => {
    const [name, code] = s.drivers[id] ?? [id, null];
    return el("li", {}, el("span", { textContent: i + 1 }), el("i", { style: `background:${colours.get(code) ?? "#c8ccd6"}` }),
      el("b", { textContent: name }), el("span", { className: "pts", textContent: `${n(pts)} pts` }));
  }));
}

function stage(y, race, partial) {
  $("#subs").replaceChildren();
  const caption = $("#caption"), deck = $("#deck"), empty = $("#empty");
  if (!replay) {
    view?.clear(); view?.spin(false); $("#transcript").hidden = true;
    empty.hidden = false; deck.hidden = true; $("#view").hidden = true;
    empty.textContent = y < 2023
      ? `${race.name}, ${race.locality ?? race.country}, ${day(race.date)}. Car positions weren't recorded publicly in ${y}, so there's no replay. The result and the championship are complete.`
      : partial ? `The position data published for the ${y} ${race.name} is missing or incomplete, so there's no replay. The result and the championship are complete.`
      : `${race.name}: the position data for this race hasn't been built yet.`;
    caption.textContent = "";
    return;
  }
  empty.hidden = true; deck.hidden = false; $("#view").hidden = false;
  if (!view) {
    try { view = makeStage(); } catch { empty.hidden = false; empty.textContent = "This browser can't draw 3D, so here's the result on its own."; deck.hidden = true; $("#view").hidden = true; return; }
  }
  view.setTrack(replay.track);
  view.setCars(replay.replay.cars);
  view.spin(true);
  $("#scrub").max = replay.replay.seconds * 10;
  $("#log").replaceChildren(...(replay.messages ?? []).map((m) => el("li", {}, el("b", { textContent: clock(m.t) + " " }), sentence(m.text))));
  $("#transcript").hidden = !(replay.messages ?? []).length;
  seek(Math.min(...replay.replay.cars.map((c) => c.p[0]?.[0] ?? 0)));
  caption.textContent = "Height comes from the cars' own position data, drawn four times taller than measured because its units aren't published. Each bead is a car in the last three minutes before the winner finished.";
}

let makeStage = () => { throw new Error("not loaded"); };

function seek(time) {
  t = Math.max(0, Math.min(time, replay.replay.seconds * 10));
  view.move(replay.replay.cars.map((c) => at(c.p, t)));
  $("#scrub").value = t; $("#clock").textContent = clock(t);
  $("#scrub").setAttribute("aria-valuetext", `${clock(t)} of ${clock(replay.replay.seconds * 10)}`);
  const said = subtitles(replay.messages ?? [], t).map(sentence);
  $("#subs").replaceChildren(...said.flatMap((s, i) => [i ? el("br") : "", el("span", { textContent: s })]).filter(Boolean));
}

function play() {
  if (timer) return stop();
  if (t >= replay.replay.seconds * 10) { seek(Math.min(...replay.replay.cars.map((c) => c.p[0]?.[0] ?? 0))); beeped = false; }
  view.spin(false);
  $("#play").textContent = "Pause";
  let last = performance.now();
  const step = (now) => {
    seek(t + (now - last) / 100 * SPEED); last = now;
    if (t >= replay.replay.seconds * 10) { finish(); return; }
    timer = requestAnimationFrame(step);
  };
  timer = requestAnimationFrame(step);
}

function stop() {
  cancelAnimationFrame(timer); timer = 0;
  $("#play").textContent = t > 0 ? "Play" : "Play the last 3 minutes";
}

// One sound, earned: two short timing beeps when the winner crosses the line, only after you pressed play.
function finish() {
  stop();
  $("#play").textContent = "Play again";
  if (beeped || $("#sound").getAttribute("aria-pressed") !== "true") return;
  beeped = true;
  try {
    const ctx = new AudioContext();
    [0, 0.18].forEach((at, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = i ? 1320 : 990; g.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.14);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + at); o.stop(ctx.currentTime + at + 0.16);
    });
    setTimeout(() => ctx.close(), 600);
  } catch { /* no audio: nothing lost */ }
}

function findings(data) {
  $("#findings").replaceChildren(...data.findings.map((f) => el("li", {},
    el("div", { className: "big", textContent: f.number }),
    el("div", {}, el("h3", { textContent: f.headline }), el("p", { textContent: f.detail }), chart(f), el("p", { className: "caveat", textContent: f.caveat ?? "" })))));
}

// A small bar chart drawn as SVG; the bars are real values, labelled at the ends.
function chart(f) {
  const s = f.series ?? []; if (!s.length) return el("span");
  const NS = "http://www.w3.org/2000/svg", W = 560, H = 90, max = Math.max(...s.map((x) => x[1])) || 1, bw = W / s.length;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", s.map(([k, v]) => `${k}: ${v}${f.unit ?? ""}`).join(", "));
  s.forEach(([k, v], i) => {
    const h = (v / max) * (H - 26), x = i * bw;
    const r = document.createElementNS(NS, "rect");
    Object.entries({ x: x + 3, y: H - 16 - h, width: bw - 6, height: h, fill: i === s.length - 1 ? "#d2491a" : "#1d4f9c" }).forEach(([a, b]) => r.setAttribute(a, b));
    const t = document.createElementNS(NS, "text");
    Object.entries({ x: x + bw / 2, y: H - 3, "text-anchor": "middle", "font-size": 11, fill: "#13213d" }).forEach(([a, b]) => t.setAttribute(a, b));
    t.textContent = k;
    svg.append(r, t);
  });
  return svg;
}

function table() {
  const rows = index.drivers.map((d) => ({ ...d, rate: d.starts ? d.wins / d.starts : 0 }));
  const draw = () => {
    const q = $("#find").value.trim().toLowerCase();
    const list = rank(rows.filter((d) => !q || d.name.toLowerCase().includes(q)), $("#sort").value === "rate" ? "rate" : $("#sort").value)
      .filter((d) => $("#sort").value !== "rate" || d.starts >= 30);
    const shown = list.slice(0, 200);
    $("#drivers tbody").replaceChildren(...shown.map((d) => el("tr", {},
      el("td", { textContent: d.name }), el("td", { textContent: d.first === d.last ? d.first : `${d.first}–${d.last}` }),
      ...["starts", "wins", "podiums", "poles", "titles"].map((k) => el("td", { textContent: n(d[k]) })))));
    $("#shown").textContent = `Showing ${n(shown.length)} of ${n(list.length)} drivers.` + ($("#sort").value === "rate" ? " Wins per start only counts drivers with 30 or more starts." : "") +
      (index.notes?.length ? " " + index.notes.map((t) => t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".")).join(" ") : "");
  };
  $("#find").addEventListener("input", draw); $("#sort").addEventListener("change", draw); draw();
}

$("#play").addEventListener("click", play);
$("#scrub").addEventListener("input", () => { stop(); seek(+$("#scrub").value); });
$("#sound").addEventListener("click", (e) => { const on = e.currentTarget.getAttribute("aria-pressed") !== "true"; e.currentTarget.setAttribute("aria-pressed", on); e.currentTarget.textContent = on ? "Sound on" : "Sound off"; });

import("./scene.js").then((m) => { makeStage = () => m.stage($("#scene"), $("#tags")); })
  .catch(() => {}).finally(() => start().catch((e) => status(`Something went wrong: ${e.message}`)));
