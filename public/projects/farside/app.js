import { media, PLACEHOLDER, downloads, DOWNLOADS_LIVE, RELEASE_BASE, ISSUES }
  from "./media.js";
import { MOON, trajectory } from "./orbit.js";

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// ---------------------------------------------------------------- pictures
// Every <img data-media="…"> is filled from the one manifest, so a swap is one edit.
for (const img of $$("img[data-media]")) {
  const m = media[img.dataset.media];
  if (!m) continue;
  img.src = `img/${m.file}`;
  img.width = m.w;
  img.height = m.h;
  img.alt = (PLACEHOLDER ? "Placeholder — " : "") + m.alt;
  const fig = img.closest("figure");
  if (fig && PLACEHOLDER && m.kind !== "icon") fig.classList.add("is-placeholder");
}

const issues = $("#issues");
if (issues) issues.href = ISSUES;

// ---------------------------------------------------------------- downloads
function detectOS() {
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipod/i.test(ua)) return "iphone";
  if (/ipad/i.test(ua)) return "iphone";
  if (/windows|win32|win64/i.test(ua)) return "windows";
  if (/macintosh|mac os x/i.test(ua)) {
    // iPadOS reports as a Mac but has a touchscreen.
    return navigator.maxTouchPoints > 2 ? "iphone" : "mac";
  }
  return "other";
}

function dlNode(dl, kind) {               // kind: "slab" (primary) | "row" (secondary)
  const label = document.createElement("span");
  label.className = "dl-label";
  label.textContent = dl.label;
  const note = document.createElement("span");
  note.className = "dl-note";
  note.textContent = DOWNLOADS_LIVE ? dl.note : "Coming soon";

  if (DOWNLOADS_LIVE) {
    const a = document.createElement("a");
    a.className = kind;
    a.href = RELEASE_BASE + dl.file;
    a.setAttribute("download", "");
    a.append(label, note);
    return a;
  }
  const el = document.createElement("div");
  el.className = `${kind} soon`;
  el.setAttribute("aria-disabled", "true");
  el.append(label, note);
  return el;
}

function buildDownloads() {
  const host = $("#downloads");
  if (!host) return;
  host.replaceChildren();
  host.dataset.live = DOWNLOADS_LIVE ? "yes" : "no";
  const os = detectOS();

  if (os === "iphone") {
    const p = document.createElement("p");
    p.className = "yours-none";
    p.textContent = "There's no iPhone or iPad build yet.";
    host.append(p);
  } else if (os !== "other") {
    const mine = downloads.filter((d) => d.os === os);
    const yours = document.createElement("div");
    yours.className = "yours";
    const h = document.createElement("p");
    h.className = "yours-head";
    h.textContent = "For your system";
    yours.append(h);
    for (const d of mine) yours.append(dlNode(d, "slab"));
    if (os === "mac") {
      const note = document.createElement("p");
      note.className = "fine";
      note.textContent = "Not sure which? Apple menu, About This Mac, tells you the chip.";
      yours.append(note);
    }
    host.append(yours);
  }

  const shown = new Set(os === "other" ? [] : downloads.filter((d) => d.os === os));
  const others = downloads.filter((d) => !shown.has(d));
  if (others.length) {
    const rest = document.createElement("div");
    rest.className = "rest";
    const h = document.createElement("p");
    h.className = "rest-head";
    h.textContent = os === "other" || os === "iphone" ? "Downloads" : "Other systems";
    rest.append(h);
    for (const d of others) rest.append(dlNode(d, "row"));
    host.append(rest);
  }
}

// ---------------------------------------------------------------- the throw
function initThrow() {
  const canvas = $("#orbit");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  const slider = $("#speed"), out = $("#speed-out"), verdict = $("#throw-verdict");
  const W = canvas.width, H = canvas.height, cx = W / 2, cy = H / 2;
  const BONE = "#EEECE6", REG = "#2E2F32", RIM = "#6f7177", HEAT = "#ff5a1f";
  const HILL = 10_000;  // launch from a 10 km hill so the arc lengthens before it orbits
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let path = null, scale = 1, raf = 0, head = 0;

  const groundRange = (p) => {
    const end = p.pts.at(-1);
    let d = Math.abs(Math.atan2(end[1], end[0]) - Math.PI / 2);  // launch is straight up at 90°
    if (d > Math.PI) d = 2 * Math.PI - d;
    return Math.max(1, Math.round(d * MOON.R / 1000));
  };
  const X = (x) => cx + x * scale;
  const Y = (y) => cy - y * scale;

  function drawTo(n) {
    ctx.clearRect(0, 0, W, H);
    // the Moon
    ctx.fillStyle = REG;
    ctx.beginPath(); ctx.arc(cx, cy, MOON.R * scale, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = RIM; ctx.stroke();
    // the path
    const pts = path.pts, last = Math.min(n, pts.length);
    ctx.lineWidth = 3;
    ctx.strokeStyle = path.outcome === "escape" ? HEAT : BONE;
    ctx.beginPath();
    for (let i = 0; i < last; i++) (i ? ctx.lineTo : ctx.moveTo).call(ctx, X(pts[i][0]), Y(pts[i][1]));
    ctx.stroke();
    // launch point and the thrown thing
    ctx.fillStyle = BONE;
    ctx.beginPath(); ctx.arc(X(0), Y(MOON.R + HILL), 4, 0, Math.PI * 2); ctx.fill();
    if (last > 0) {
      const p = pts[last - 1];
      ctx.fillStyle = path.outcome === "land" && last === pts.length ? HEAT : BONE;
      ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 6, 0, Math.PI * 2); ctx.fill();
    }
  }

  function animate() {
    head += Math.max(1, Math.round(path.pts.length / 90));
    if (head >= path.pts.length) head = path.pts.length;
    drawTo(head);
    if (head < path.pts.length) raf = requestAnimationFrame(animate);
  }

  function compute() {
    cancelAnimationFrame(raf);
    const v = Number(slider.value);
    out.textContent = v + " m/s";
    path = trajectory(v, { dt: 4, maxSteps: 80000, far: 6, h: HILL });
    const reach = Math.max(MOON.R * 1.08, Math.min(path.max * 1.08, MOON.R * 6));
    scale = (Math.min(W, H) / 2 - 16) / reach;
    verdict.textContent =
      path.outcome === "land" ? `It arcs over and lands about ${groundRange(path)} km on. Throw it harder.`
      : path.outcome === "orbit" ? `At ${v} m/s it stops landing. It's in orbit — your ship can come and fetch you.`
      : `At ${v} m/s it's past escape speed. It's gone, and it isn't coming back.`;
    if (reduce.matches) { head = path.pts.length; drawTo(head); }
    else { head = 0; animate(); }
  }

  slider.addEventListener("input", compute);
  for (const b of $$(".presets button"))
    b.addEventListener("click", () => { slider.value = b.dataset.speed; compute(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) cancelAnimationFrame(raf); });
  compute();
}

buildDownloads();
initThrow();

// Keep the manual offset separate from the steady CSS turn.
const screens = $(".screens");
let dragAngle = 0;
let dragStart;
screens.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || getComputedStyle(screens).animationName === "none") return;
  screens.setPointerCapture(event.pointerId);
  screens.classList.add("dragging");
  dragStart = event.clientX;
});
screens.addEventListener("pointermove", event => {
  if (!screens.classList.contains("dragging") || !screens.hasPointerCapture(event.pointerId)) return;
  dragAngle += (event.clientX - dragStart) * 180 / screens.clientWidth;
  dragStart = event.clientX;
  screens.style.setProperty("--drag", dragAngle + "deg");
});
screens.addEventListener("lostpointercapture", () => screens.classList.remove("dragging"));
