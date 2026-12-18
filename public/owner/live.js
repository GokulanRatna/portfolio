// A timetable of who is doing what. Each model has a row, time runs left to right, and
// threads show Claude handing the work out. Only a job still running gets colour.
const ROWS = [["claude", "Claude"], ["codex", "Codex"], ["deepseek", "DeepSeek"], ["local", "Qwen"]];
const NAMES = Object.fromEntries(ROWS);
const LOST = 1800;  // half an hour without an ending: assume it died
const $ = (id) => document.getElementById(id);
let jobs = [], skew = 0, chosen = null, poll, clock, active = false, onSignOut, stale = false;

const now = () => Date.now() / 1000 + skew;
const lost = (j) => j.state === "running" && now() - j.started > LOST;
const working = (j) => j.state === "running" && !lost(j);
const title = (j) => j.label || "Untitled job";
function took(s) {
  s = Math.max(0, Math.round(s));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m`;
}

function make(tag, attrs, text) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text) el.textContent = text;
  return el;
}

// Jobs that overlap in time go on separate lines within their model's row.
function stack(list) {
  const ends = [];
  return [...list].sort((a, b) => a.started - b.started).map((j) => {
    const end = j.ended ?? (lost(j) ? j.started : Infinity);
    let line = ends.findIndex((e) => e <= j.started);
    if (line < 0) line = ends.length;
    ends[line] = end;
    return [j, line];
  });
}

// Zoom to what matters: everything running, or else the last batch. Between 1 and 30 minutes.
function span(t) {
  const busy = jobs.filter(working), last = jobs.find((j) => j.ended);
  const from = busy.length ? Math.min(...busy.map((j) => j.started)) : last ? last.started : t;
  return Math.min(LOST, Math.max(60, (t - from) * 1.3));
}

function drawBoard() {
  const board = $("board"), width = board.clientWidth || 600, t = now(), SPAN = span(t), left = width < 500 ? 88 : 120;
  const x = (s) => left + (width - left - 2) * Math.min(1, Math.max(0, 1 - (t - s) / SPAN));
  const recent = jobs.filter((j) => !lost(j) && (j.ended ?? t) > t - SPAN);
  const out = [], bars = [];
  let y = 8;
  const claudeY = y + 18;
  for (const [key, name] of ROWS) {
    const lines = stack(recent.filter((j) => j.worker === key));
    const height = 24 + 18 * Math.max(1, ...lines.map(([, l]) => l + 1));
    out.push(make("text", { class: "name", x: 0, y: y + 24 }, name));
    out.push(make("path", { class: "rule", d: `M0 ${y + height}H${width}` }));
    for (const [j, l] of lines) {
      const x0 = x(j.started), x1 = Math.max(x0 + 3, x(j.ended ?? t)), top = y + 12 + l * 18;
      const on = working(j) ? " working" : "";
      if (t - j.started < SPAN)  // one thread per job, leaving Claude's row at the moment of the split
        out.push(make("path", { class: "thread" + on, d: `M${x0 - 10} ${claudeY}C${x0} ${claudeY} ${x0 - 10} ${top + 6} ${x0} ${top + 6}` }));
      const bar = make("rect", { class: `bar ${j.state}${on}${j.id === chosen ? " chosen" : ""}`, x: x0, y: top, width: x1 - x0, height: 12 });
      bar.addEventListener("click", () => choose(j.id));
      bars.push(bar);
    }
    y += height;
  }
  for (const part of [1, 0.5, 0]) {
    out.push(make("text", { x: x(t - part * SPAN), y: y + 18, "text-anchor": part === 1 ? "start" : part ? "middle" : "end" },
      part ? `${took(part * SPAN)} ago` : "now"));
  }
  board.setAttribute("viewBox", `0 0 ${width} ${y + 24}`);
  board.setAttribute("height", y + 24);
  board.replaceChildren(...out, ...bars);
}

function drawSummary() {
  const busy = jobs.filter(working), names = [...new Set(busy.map((j) => NAMES[j.worker]))];
  const last = Math.max(0, ...jobs.map((j) => j.ended ?? 0));
  const text = stale ? "Lost touch with the site. Trying again."
    : busy.length ? `${new Intl.ListFormat("en-GB").format(names)} working on ${busy.length} ${busy.length === 1 ? "job" : "jobs"}.`
    : last ? `All quiet. The last job ended ${took(now() - last)} ago.`
    : "No jobs yet. They’ll appear here as Claude hands them out.";
  // Announced to screen readers, so only touch it when the news changes.
  const kind = stale ? "stale" : busy.map((j) => j.id).join() || "quiet";
  if ($("summary").dataset.kind !== kind || !busy.length) $("summary").setAttribute("aria-live", busy.length || stale ? "polite" : "off");
  if ($("summary").textContent !== text) $("summary").textContent = text;
  $("summary").dataset.kind = kind;
}

function drawJobs() {
  $("jobs").hidden = !jobs.length;
  $("jobs").tBodies[0].replaceChildren(...jobs.slice(0, 20).map((j) => {
    const tr = document.createElement("tr"), small = document.createElement("small");
    tr.id = "job-" + j.id;
    tr.className = (working(j) ? "working " : "") + (j.id === chosen ? "chosen" : "");
    tr.insertCell().textContent = title(j);
    small.textContent = [j.place && `in ${j.place}`, new Date(j.started * 1000).toLocaleTimeString("en-GB")].filter(Boolean).join(", ");
    tr.cells[0].append(small);
    tr.insertCell().textContent = j.worker === "deepseek" && j.model ? j.model.replace("deepseek-", "DeepSeek ") : NAMES[j.worker];
    tr.insertCell().textContent = working(j) ? took(now() - j.started)
      : lost(j) ? "Never reported back" : (j.state === "failed" ? "Failed after " : "") + took(j.ended - j.started);
    return tr;
  }));
}

function draw() { drawSummary(); drawBoard(); drawJobs(); }
function choose(id) {
  chosen = chosen === id ? null : id;
  draw();
  if (chosen) document.getElementById("job-" + id)?.scrollIntoView({ block: "nearest" });
}

async function refresh() {
  clearTimeout(poll);
  if (!active || document.hidden) return;
  try {
    const r = await fetch("/api/owner/live");
    if (!active) return;
    if (r.status === 401) return onSignOut();
    if (!r.ok) throw new Error();
    const data = await r.json();
    if (!active) return;
    jobs = data.jobs;
    skew = data.now - Date.now() / 1000;
    stale = false;
  } catch { stale = true; }
  if (!active) return;
  draw();
  clearTimeout(poll);
  poll = setTimeout(refresh, stale ? 8000 : 2000);
}

export function startLive(signOut) {
  onSignOut = signOut;
  if (active) return;
  active = true;
  $("live").hidden = false;
  refresh();
  clock = setInterval(() => { if (!document.hidden) draw(); }, 1000);
}
export function stopLive() {
  active = false;
  clearTimeout(poll);
  clearInterval(clock);
  jobs = [];
  chosen = null;
  $("live").hidden = true;
  $("board").replaceChildren();
  $("jobs").tBodies[0].replaceChildren();
  $("summary").textContent = "";
}
document.addEventListener("visibilitychange", refresh);
