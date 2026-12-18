import { startLive, stopLive } from "./live.js";

const $ = (id) => document.getElementById(id);
const post = (path, body) => fetch("/api/owner/" + path, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}),
});
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
const show = (m, v) => m.unit === "usd" ? "$" + v.toFixed(4) : number.format(v) + (m.unit ? " " + m.unit : "");

function signedIn(yes) {
  $("login").hidden = yes;
  $("out").hidden = $("table").hidden = !yes;
  if (yes) startLive(() => { signedIn(false); $("status").textContent = "You’ve been signed out. Sign in again."; });
  else stopLive();
  if (!yes) $("table").tBodies[0].replaceChildren();
}

async function load() {
  let data;
  try {
    const r = await fetch("/api/owner/metrics");
    if (r.status === 401) {
      signedIn(false);
      $("status").textContent = "Sign in to see every number.";
      return;
    }
    if (!r.ok) throw new Error();
    data = await r.json();
  } catch {
    $("status").textContent = "Couldn’t load the numbers. Check your connection and reload.";
    return;
  }
  const rows = data.metrics.map((m) => {
    const points = data.series[m.key] ?? [];
    const change = points.length > 1 ? m.value - points[0][1] : null;
    const tr = document.createElement("tr");
    const cells = [m.label || m.key, show(m, m.value),
      change === null ? "Not enough history" : (change > 0 ? "+" : "") + show(m, change),
      m.public ? "Everyone" : "Only you", new Date(m.updated_at * 1000).toLocaleString("en-GB")];
    for (const text of cells) tr.insertCell().textContent = text;
    return tr;
  });
  $("table").tBodies[0].replaceChildren(...rows);
  signedIn(true);
  $("status").textContent = `${data.metrics.filter((m) => !m.public).length} of ${data.metrics.length} are hidden from visitors.`;
}

const PROBLEMS = { 401: "That password isn’t right.", 429: "Too quick. Wait three seconds and try again.",
  503: "Sign-in isn’t set up yet: the site has no owner password." };
$("login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.submitter ?? $("login").querySelector("button");
  button.disabled = true;
  try {
    const r = await post("login", { password: $("password").value });
    if (!r.ok) { $("status").textContent = PROBLEMS[r.status] ?? "Sign-in failed. Try again."; return; }
    $("password").value = "";
    await load();
  } catch {
    $("status").textContent = "No connection. Try again.";
  } finally { button.disabled = false; }
});
$("out").addEventListener("click", async () => {
  try { if (!(await post("logout")).ok) throw new Error(); } catch {
    $("status").textContent = "Couldn’t sign out. You’re still signed in on this device.";
    return;
  }
  signedIn(false);
  $("status").textContent = "Signed out.";
});
load();
