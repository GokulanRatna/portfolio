// Portfolio API: public metrics widgets, Snake leaderboard, uptime checks.
// Devices (Mac, Raspberry Pi…) POST metrics with the METRICS_TOKEN secret.
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// Everything the site needs is same-origin, so the policy can be strict.
const SECURITY = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};
function secure(res) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
  return out;
}

// Parse a small JSON body; anything over the cap is dropped, whatever content-length claims.
async function readJson(req, max) {
  if (Number(req.headers.get("content-length")) > max || !req.body) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of req.body) {
    if ((size += chunk.byteLength) > max) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(await new Blob(chunks).text()); } catch { return null; }
}

const sha = async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha(a), sha(b)]);
  return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0;
}

const now = () => Math.floor(Date.now() / 1000);

async function putMetric(db, m) {
  const ts = now();
  await db.batch([
    db.prepare(
      `INSERT INTO metrics (key,label,unit,value,public,updated_at) VALUES (?1,?2,?3,?4,?5,?6)
       ON CONFLICT(key) DO UPDATE SET label=COALESCE(?2,label), unit=COALESCE(?3,unit),
       value=?4, public=?5, updated_at=?6`
    ).bind(m.key, m.label ?? null, m.unit ?? null, m.value, m.public === false ? 0 : 1, ts),
    db.prepare("INSERT INTO points (key,ts,value) VALUES (?1,?2,?3)").bind(m.key, ts, m.value),
  ]);
}

async function incr(db, key, label, by = 1) {
  const row = await db.prepare("SELECT value FROM metrics WHERE key=?1").bind(key).first();
  await putMetric(db, { key, label, value: (row?.value ?? 0) + by });
}

// One write per IP per `secs`, so the leaderboard can't be flooded.
async function rateLimited(env, req, secs, scope) {
  const db = env.DB;
  const ip = scope + (req.headers.get("cf-connecting-ip") || "anon");
  // salted, so the stored id cannot be turned back into an IP address
  const id = [...(await sha(env.METRICS_TOKEN + ip))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  const row = await db.prepare("SELECT ts FROM hits WHERE ip=?1").bind(id).first();
  if (row && now() - row.ts < secs) return true;
  await db.prepare("INSERT INTO hits (ip,ts) VALUES (?1,?2) ON CONFLICT(ip) DO UPDATE SET ts=?2").bind(id, now()).run();
  return false;
}

async function api(req, env, url) {
  const { DB } = env;
  const path = url.pathname;

  if (path === "/api/metrics" && req.method === "GET") {
    const { results: metrics } = await DB.prepare(
      "SELECT key,label,unit,value,updated_at FROM metrics WHERE public=1 ORDER BY key"
    ).all();
    const since = now() - 30 * 86400;
    const { results: pts } = await DB.prepare(
      "SELECT p.key,p.ts,p.value FROM points p JOIN metrics m ON m.key=p.key WHERE m.public=1 AND p.ts>?1 ORDER BY p.ts"
    ).bind(since).all();
    const series = {};
    for (const p of pts) (series[p.key] ??= []).push([p.ts, p.value]);
    return json({ metrics, series });
  }

  if (path === "/api/metrics" && req.method === "POST") {
    const auth = req.headers.get("authorization") || "";
    if (!env.METRICS_TOKEN || !(await sameSecret(auth, `Bearer ${env.METRICS_TOKEN}`))) return json({ error: "unauthorised" }, 401);
    const body = await readJson(req, 32_000);
    const list = Array.isArray(body?.metrics) ? body.metrics.slice(0, 50) : [];
    for (const m of list) {
      if (typeof m?.key !== "string" || !/^[a-z0-9._-]{1,64}$/.test(m.key) || !Number.isFinite(m.value)) continue;
      await putMetric(DB, m);
    }
    return json({ ok: true, stored: list.length });
  }

  if (path === "/api/scores" && req.method === "GET") {
    const { results } = await DB.prepare("SELECT name,score FROM scores ORDER BY score DESC, ts ASC LIMIT 10").all();
    return json({ top: results });
  }

  if (path === "/api/scores" && req.method === "POST") {
    if (req.headers.get("origin") !== url.origin) return json({ error: "forbidden" }, 403);
    const body = await readJson(req, 500);
    if (!body) return json({ error: "bad request" }, 400);
    const score = Math.floor(Number(body.score));
    if (!Number.isFinite(score) || score < 0 || score > 20000) return json({ error: "bad score" }, 400);
    const name = String(body.name || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
    if (!name) {
      // anonymous "game finished" ping: only bumps the games counter
      if (await rateLimited(env, req, 3, "g:")) return json({ error: "slow down" }, 429);
      await incr(DB, "snake.games", "Snake games played");
    } else {
      if (score <= 0) return json({ error: "bad score" }, 400);
      if (await rateLimited(env, req, 8, "s:")) return json({ error: "slow down" }, 429);
      await DB.prepare("INSERT INTO scores (name,score,ts) VALUES (?1,?2,?3)").bind(name, score, now()).run();
    }
    return json({ ok: true });
  }

  return json({ error: "not found" }, 404);
}

// Every 30 min: is Ohm Training up, and how fast?
async function checkUptime(env) {
  const t0 = Date.now();
  let up = 0;
  try {
    const r = await fetch("https://app.ohmtraining.app/", { cf: { cacheTtl: 0 } });
    up = r.ok ? 1 : 0;
  } catch {}
  await putMetric(env.DB, { key: "ohm.up", label: "Ohm Training online", value: up });
  if (up) await putMetric(env.DB, { key: "ohm.ms", label: "Ohm Training response", unit: "ms", value: Date.now() - t0 });
  // keep the tables small, and forget rate-limit ids after a day
  await env.DB.prepare("DELETE FROM hits WHERE ts < ?1").bind(now() - 86400).run();
  await env.DB.prepare("DELETE FROM points WHERE ts < ?1").bind(now() - 90 * 86400).run();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname === "www.gokulan.uk") {
      url.hostname = "gokulan.uk";
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname.startsWith("/api/")) {
      try { return secure(await api(req, env, url)); }
      catch (e) { return secure(json({ error: "server error" }, 500)); }
    }
    return secure(await env.ASSETS.fetch(req));
  },
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(checkUptime(env));
  },
};
