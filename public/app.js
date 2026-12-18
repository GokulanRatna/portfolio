import { mountSnake, bindDpad } from "/snake.js";

document.getElementById("year").textContent = new Date().getFullYear();

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---------- live metrics
const LABELS = {
  "ohm.up": "Ohm Training", "ohm.ms": "Ohm Training response time",
  "snake.games": "Snake games played", "router.calls": "AI tasks routed",
  "router.spend_usd": "AI spend (DeepSeek)", "router.tokens_offloaded": "Tokens handled off-Claude",
  "router.codex_tasks": "Codex tasks", "router.local_calls": "Local model calls",
};
const nf = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });

function fmt(m, style) {
  if (m.key === "ohm.up" || style === "status") return m.value ? "Online" : "Down";
  if (style === "count") return Math.round(m.value).toLocaleString("en-GB");
  if (m.unit === "usd") return "$" + m.value.toFixed(m.value < 1 ? 3 : 2);
  if (m.unit === "ms") return Math.round(m.value) + " ms";
  return nf.format(m.value);
}

function ago(ts) {
  const s = Date.now() / 1000 - ts;
  if (s < 90) return "just now";
  if (s < 5400) return Math.round(s / 60) + " min ago";
  if (s < 129600) return Math.round(s / 3600) + " h ago";
  return Math.round(s / 86400) + " d ago";
}

function spark(points) {
  if (!points || points.length < 2) return "";
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)], [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const d = points.map(([x, y], i) =>
    `${i ? "L" : "M"}${(((x - x0) / (x1 - x0 || 1)) * 100).toFixed(1)},${(38 - ((y - y0) / (y1 - y0 || 1)) * 34).toFixed(1)}`
  ).join("");
  return `<svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}

export let latest = null;  // wall.js draws from this
async function loadMetrics() {
  let data;
  try {
    const r = await fetch("/api/metrics");
    if (!r.ok) throw new Error(r.status);
    data = await r.json();
  } catch {  // keep any numbers already showing; own up to the ones that never came
    if (latest) return;
    for (const el of document.querySelectorAll("[data-metric]")) el.textContent = el.dataset.format === "status-long" ? "Couldn’t check just now" : "—";
    document.getElementById("widgets").textContent = "The live numbers aren’t answering. Trying again in a minute.";
    return;
  }
  const byKey = Object.fromEntries(data.metrics.map((m) => [m.key, m]));

  for (const el of document.querySelectorAll("[data-metric]")) {
    const m = byKey[el.dataset.metric];
    if (!m) { el.textContent = "—"; continue; }
    if (el.dataset.format === "status-long") {
      el.textContent = m.value ? `Online, checked ${ago(m.updated_at)}` : "Not answering right now";
      el.className = "status " + (m.value ? "up" : "down");
    } else el.textContent = fmt(m, el.dataset.format);
  }

  latest = data;
  document.dispatchEvent(new Event("metrics"));

  const root = document.getElementById("widgets");
  root.innerHTML = data.metrics.map((m) => `
    <div class="widget">
      <div class="label">${esc(LABELS[m.key] || m.label || m.key)}</div>
      <div class="value">${fmt(m)}</div>
      ${m.key === "ohm.up" ? "" : spark(data.series[m.key])}
      <div class="when">Updated ${ago(m.updated_at)}</div>
    </div>`).join("") || `<p class="muted">No data yet.</p>`;
}
loadMetrics();
setInterval(loadMetrics, 60_000);

// ---------- snake + leaderboard
async function loadLeaders() {
  const ol = document.getElementById("leaders");
  try {
    const { top } = await (await fetch("/api/scores")).json();
    ol.innerHTML = top.length
      ? top.map((r) => `<li><span>${esc(r.name)}</span><strong>${Number(r.score)}</strong></li>`).join("")
      : `<li class="muted">No scores yet. Be the first.</li>`;
  } catch { ol.innerHTML = `<li class="muted">Leaderboard offline.</li>`; }
}
loadLeaders();

const form = document.getElementById("submit-score");
let lastScore = 0, lastRun = null;
let gameId = 0;
const canvas = document.getElementById("snake");
const game = mountSnake(canvas, {
  onGameOver(score, run) {
    gameId++;
    form.querySelector("button").disabled = false;
    lastScore = score;
    lastRun = run;
    // count every game; offer the leaderboard for non-zero scores
    fetch("/api/scores", { method: "POST", headers: { "content-type": "application/json" },
      body: "{}" }).catch(() => {});
    if (score > 0 && run) {
      document.getElementById("final").textContent = score;
      form.hidden = false;
      document.getElementById("initials").focus({ preventScroll: true });
    }
  },
  onScore() { form.hidden = true; },
});
bindDpad(document.getElementById("dpad"), game);
addEventListener("hashchange", () => game.pause());  // leaving the game's page

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("initials").value.trim();
  if (!name) return;
  const submittedGame = gameId;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const r = await fetch("/api/scores", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...lastRun, name }) });
    if (!r.ok) throw new Error("Score rejected");
  } catch {
    if (!form.hidden && submittedGame === gameId) {
      document.getElementById("final").textContent = lastScore + ". Couldn’t save your score. Please try again";
    }
    return;
  } finally {
    if (submittedGame === gameId) button.disabled = false;
  }
  if (form.hidden || submittedGame !== gameId) return;
  form.hidden = true;
  loadLeaders();
  canvas.focus();
});
