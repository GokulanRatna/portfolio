// The Snake section: the C build and the Python build side by side, one shared leaderboard,
// and a balance that weighs the two downloads against each other. app.js calls initPlay().
import { mountSnake } from "/snake.js";
import { mountSnakePy } from "/snakepy.js";
import { bindDpad } from "/snakecore.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const $ = (id) => document.getElementById(id);

// Real, measured sizes of the extra bytes each build pulls, gzipped as the Worker serves them.
const WIRE = { c: 2.2, py: 231 };  // KB over the wire

const STATE_TEXT = {
  idle: "Tap to load", loading: "Loading…", ready: "Ready — press space or tap",
  running: "Playing", paused: "Paused", over: "Game over",
  broken: "Couldn’t load", destroyed: "",
};

export function initPlay() {
  const cCanvas = $("snake"), pyCanvas = $("snakepy");
  if (!cCanvas || !pyCanvas) return;  // not on the home page

  // ---------- leaderboard
  async function loadLeaders() {
    const ol = $("leaders");
    try {
      const { top } = await (await fetch("/api/scores", { signal: AbortSignal.timeout(6000) })).json();
      ol.innerHTML = top.length
        ? top.map((r) => {
            const py = r.build === "py";
            return `<li><span class="ent"><span class="badge ${py ? "py" : "c"}">${py ? "Py" : "C"}</span>${esc(r.name)}</span><strong>${Number(r.score)}</strong></li>`;
          }).join("")
        : `<li class="muted">No scores yet. Be the first.</li>`;
    } catch { ol.innerHTML = `<li class="muted">Leaderboard offline.</li>`; }
  }
  loadLeaders();

  // ---------- shared submit form. One pending offer at a time, captured as a snapshot so a
  // second game ending can't swap the run out from under the score shown on screen.
  const form = $("submit-score"), final = $("final"), finalBuild = $("final-build"), initials = $("initials");
  let pending = null;  // { score, run, build } currently offered, or null

  function over(build) {
    return (score, run) => {
      // count every finished game; the board offer is only for a ranked, non-zero score
      fetch("/api/scores", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
      if (score > 0 && run) {
        pending = { score, run, build };
        final.textContent = score;
        finalBuild.textContent = build === "py" ? "Python" : "C";
        form.querySelector("button").disabled = false;
        form.hidden = false;
        initials.focus({ preventScroll: true });
      }
    };
  }
  // Starting a new run on the build that owns the shown offer discards it; the other build leaves it.
  const newRunOn = (build) => () => {
    if (!form.hidden && pending && pending.build === build) { form.hidden = true; pending = null; }
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = initials.value.trim();
    if (!name || !pending) return;
    const snap = pending, button = form.querySelector("button");
    button.disabled = true;
    const fail = (msg) => { if (pending === snap) { final.textContent = snap.score + msg; button.disabled = false; } };
    let r;
    try {
      r = await fetch("/api/scores", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...snap.run, name, build: snap.build }), signal: AbortSignal.timeout(6000) });
    } catch { return fail(". Couldn’t reach the board — please try again"); }
    if (pending !== snap) return;            // a newer game-over has replaced the offer mid-request
    if (r.status === 409) { form.hidden = true; pending = null; loadLeaders(); return; }  // already saved
    if (r.status === 429) return fail(". The board’s busy — wait a few seconds and try again");
    if (!r.ok) return fail(". Couldn’t save — please try again");
    form.hidden = true; pending = null;
    loadLeaders();
    (snap.build === "py" ? pyCanvas : cCanvas).focus();
  });

  // ---------- the two games
  const cState = $("c-state"), pyState = $("py-state");
  const setState = (el, s) => { if (STATE_TEXT[s] !== undefined) el.textContent = STATE_TEXT[s]; };

  const cGame = mountSnake(cCanvas, {
    onScore: newRunOn("c"), onGameOver: over("c"),
    onState: (s) => setState(cState, s),
  });
  bindDpad($("dpad"), cGame);

  // the balance reacts to the Python build actually loading
  const balance = $("balance"), pySub = $("py-sub"), boot = $("boot");
  const pyGame = mountSnakePy(pyCanvas, {
    onScore: newRunOn("py"), onGameOver: over("py"),
    onState: (s) => {
      setState(pyState, s);
      if (s === "loading") pySub.textContent = "downloading…";
      if (s === "broken") pySub.textContent = "couldn’t load";
    },
    onBoot: (ms) => {
      const n = Math.round(ms);
      balance.classList.add("weighed");   // the weight has landed on the pan
      pySub.textContent = `ready in ${n} ms`;
      boot.textContent = ` On your device that took ${n} ms.`;
    },
  });
  bindDpad($("dpadpy"), pyGame);

  addEventListener("hashchange", () => { cGame.pause(); pyGame.pause(); });

  // ---------- "how long before you can play?" bars, computed from the real byte counts
  const speeds = $("speeds");
  const REF = WIRE.py / 50;  // Python on the slowest connection fills the bar; faster = shorter
  const fmtT = (t) => (t < 0.05 ? "instant" : t < 1 ? t.toFixed(2) + " s" : t.toFixed(1) + " s");
  function drawBars(kbs) {
    const tc = WIRE.c / kbs, tpy = WIRE.py / kbs;
    const w = (t) => Math.max(0.6, Math.min(100, (t / REF) * 100)) + "%";
    $("bar-c").style.width = w(tc);
    $("bar-py").style.width = w(tpy);
    $("t-c").textContent = fmtT(tc);
    $("t-py").textContent = fmtT(tpy);
  }
  speeds.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    for (const x of speeds.children) x.setAttribute("aria-pressed", String(x === b));
    drawBars(Number(b.dataset.kbs));
  });
  drawBars(50);
}
