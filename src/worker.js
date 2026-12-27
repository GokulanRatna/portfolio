// Portfolio API: public metrics widgets, Snake leaderboard, uptime checks.
// Devices (Mac, Raspberry Pi…) POST metrics with the METRICS_TOKEN secret.
import snakeWasm from "../public/snake.wasm";
import { MAX_TICKS, replay } from "./replay.js";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// Everything the site needs is same-origin, so the policy can be strict.
const SECURITY = {
  "content-security-policy":
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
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

// Owner sign-in: one long password (OWNER_KEY secret), then a signed cookie that expires.
// The cookie is signed with the password itself, so changing it signs every device out.
const COOKIE = "__Host-owner";
const OWNER_DAYS = 30;
// The live secret was saved as "Ownerkey"; Cloudflare can't rename one, so either name works.
const ownerKey = (env) => env.OWNER_KEY ?? env.Ownerkey;
const ownerReady = (env) => typeof ownerKey(env) === "string" && ownerKey(env).length >= 16;

async function hmac(secret, message) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const ownerSig = (env, expires) => hmac(ownerKey(env), "owner:" + expires);
async function isOwner(req, env) {
  if (!ownerReady(env)) return false;
  const found = (req.headers.get("cookie") || "").match(/(?:^|;\s*)__Host-owner=(\d{1,12})\.([0-9a-f]{64})(?:;|$)/);
  if (!found || Number(found[1]) <= now()) return false;
  return sameSecret(found[2], await ownerSig(env, found[1]));
}
function withCookie(res, value, maxAge) {
  res.headers.append("set-cookie", `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`);
  return res;
}

async function putMetric(db, m) {
  const ts = now();
  await db.batch([
    db.prepare(
      `INSERT INTO metrics (key,label,unit,value,public,updated_at) VALUES (?1,?2,?3,?4,COALESCE(?5,1),?6)
       ON CONFLICT(key) DO UPDATE SET label=COALESCE(?2,label), unit=COALESCE(?3,unit),
       value=?4, public=COALESCE(?5,public), updated_at=?6`
    ).bind(m.key, m.label ?? null, m.unit ?? null, m.value, m.public == null ? null : Number(m.public !== false), ts),
    db.prepare("INSERT INTO points (key,ts,value) VALUES (?1,?2,?3)").bind(m.key, ts, m.value),
  ]);
}

async function incr(db, key, label, by = 1) {
  await db.batch([
    db.prepare(
      `INSERT INTO metrics (key,label,value,updated_at) VALUES (?1,?2,?3,?4)
       ON CONFLICT(key) DO UPDATE SET label=?2, value=COALESCE(value,0)+?3, updated_at=?4`
    ).bind(key, label, by, now()),
    db.prepare(
      "INSERT INTO points (key,ts,value) SELECT key,updated_at,value FROM metrics WHERE key=?1"
    ).bind(key),
  ]);
}

// One write per IP per `secs`, so the leaderboard can't be flooded.
async function rateLimited(env, req, secs, scope) {
  const db = env.DB;
  const ip = scope + (req.headers.get("cf-connecting-ip") || "anon");
  // salted, so the stored id cannot be turned back into an IP address
  const id = [...(await sha(env.METRICS_TOKEN + ip))].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
  // One statement, so two requests at once can't both find the slot free.
  const took = await db.prepare(
    "INSERT INTO hits (ip,ts) VALUES (?1,?2) ON CONFLICT(ip) DO UPDATE SET ts=?2 WHERE ts<=?2-?3"
  ).bind(id, now(), secs).run();
  return !took.meta.changes;
}

// A ranked run: the server picks the seed, the player sends back only their turns, and the server
// replays them. Each seed counts once. It stops made-up scores, not a program that plays well.
const RUN_SECS = 12 * 3600;
async function newRun(env) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0] || 1;
  const run = `${seed}.${now() + RUN_SECS}.${crypto.randomUUID()}`;
  return { seed, run: `${run}.${await hmac(env.METRICS_TOKEN, "run:" + run)}` };
}
async function scoreRun(env, run, turns) {
  const m = typeof run === "string" && run.match(/^((\d{1,10})\.(\d{1,12})\.([0-9a-f-]{36}))\.([0-9a-f]{64})$/);
  if (!m || Number(m[3]) <= now() || !(await sameSecret(m[5], await hmac(env.METRICS_TOKEN, "run:" + m[1])))) return null;
  if (!Array.isArray(turns) || turns.length % 2 || turns.length > 20_000) return null;
  for (let i = 0; i < turns.length; i += 2) {
    const [tick, dir] = [turns[i], turns[i + 1]];
    if (!Number.isInteger(tick) || tick < (turns[i - 2] ?? 0) || tick >= MAX_TICKS || ![0, 1, 2, 3].includes(dir)) return null;
  }
  const score = replay(snakeWasm, Number(m[2]), turns);
  return score ? { score, id: "run:" + m[4] } : null;
}

async function hasToken(req, env) {
  return !!env.METRICS_TOKEN && sameSecret(req.headers.get("authorization") || "", `Bearer ${env.METRICS_TOKEN}`);
}

async function readMetrics(db, all) {
  const only = all ? "1=1" : "m.public=1";
  const { results: metrics } = await db.prepare(
    `SELECT key,label,unit,value,updated_at${all ? ",public" : ""} FROM metrics m WHERE ${only} ORDER BY key`
  ).all();
  const { results: pts } = await db.prepare(
    `SELECT p.key,p.ts,p.value FROM points p JOIN metrics m ON m.key=p.key WHERE ${only} AND p.ts>?1 ORDER BY p.ts`
  ).bind(now() - 30 * 86400).all();
  const series = {};
  for (const p of pts) (series[p.key] ??= []).push([p.ts, p.value]);
  return { metrics, series };
}

async function api(req, env, url) {
  const { DB } = env;
  const path = url.pathname;

  if (path === "/api/metrics" && req.method === "GET") {
    return json(await readMetrics(DB, false));
  }

  if (path === "/api/metrics" && req.method === "POST") {
    if (!(await hasToken(req, env))) return json({ error: "unauthorised" }, 401);
    const body = await readJson(req, 32_000);
    const list = Array.isArray(body?.metrics) ? body.metrics.slice(0, 50) : [];
    let stored = 0;
    for (const m of list) {
      if (typeof m?.key !== "string" || !/^[a-z0-9._-]{1,64}$/.test(m.key) || !Number.isFinite(m.value)) continue;
      await putMetric(DB, m);
      stored++;
    }
    return json({ ok: true, stored });
  }

  if (path === "/api/owner/metrics" && req.method === "GET") {
    if (!(await isOwner(req, env))) return json({ error: "sign in" }, 401);
    return json(await readMetrics(DB, true));
  }

  // The router reports each job as it starts and ends. Names and timings only, never prompts.
  if (path === "/api/live" && req.method === "POST") {
    if (!(await hasToken(req, env))) return json({ error: "unauthorised" }, 401);
    const b = await readJson(req, 2000);
    const text = (v, max) => (typeof v === "string" && v ? v.slice(0, max) : null);
    if (!/^[0-9a-f]{32}$/.test(b?.id) || !["codex", "deepseek", "local"].includes(b.worker) ||
        !["running", "done", "failed"].includes(b.state)) return json({ error: "bad request" }, 400);
    const ended = b.state === "running" ? null : now();
    const secs = Number.isFinite(b.secs) ? Math.min(Math.max(b.secs, 0), 86400) : 0;
    await DB.prepare(
      `INSERT INTO jobs (id,batch,worker,model,label,place,state,started,ended) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
       ON CONFLICT(id) DO UPDATE SET state=?7, ended=?9 WHERE ?9 IS NOT NULL`
    ).bind(b.id, text(b.batch, 32), b.worker, text(b.model, 40), text(b.label, 60), text(b.place, 60),
      b.state, Math.round(now() - secs), ended).run();
    return json({ ok: true });
  }

  if (path === "/api/owner/live" && req.method === "GET") {
    if (!(await isOwner(req, env))) return json({ error: "sign in" }, 401);
    const { results: jobs } = await DB.prepare("SELECT * FROM jobs ORDER BY started DESC LIMIT 60").all();
    return json({ now: now(), jobs });
  }

  if ((path === "/api/owner/login" || path === "/api/owner/logout") && req.method === "POST") {
    if (req.headers.get("origin") !== url.origin) return json({ error: "forbidden" }, 403);
    if (path.endsWith("logout")) return withCookie(json({ ok: true }), "", 0);
    if (!ownerReady(env)) return json({ error: "not set up" }, 503);
    if (await rateLimited(env, req, 3, "o:")) return json({ error: "slow down" }, 429);
    const body = await readJson(req, 1000);
    if (typeof body?.password !== "string" || !(await sameSecret(body.password, ownerKey(env)))) {
      return json({ error: "wrong password" }, 401);
    }
    const age = OWNER_DAYS * 86400, expires = now() + age;
    return withCookie(json({ ok: true }), `${expires}.${await ownerSig(env, expires)}`, age);
  }

  if (path === "/api/scores" && req.method === "GET") {
    const { results } = await DB.prepare("SELECT name,score,build FROM scores ORDER BY score DESC, ts ASC LIMIT 10").all();
    return json({ top: results.map((r) => ({ ...r, build: r.build === "py" ? "py" : "c" })) });
  }

  if (path === "/api/snake/run" && req.method === "GET") return json(await newRun(env));

  if (path === "/api/scores" && req.method === "POST") {
    if (req.headers.get("origin") !== url.origin) return json({ error: "forbidden" }, 403);
    const body = await readJson(req, 120_000);
    if (!body) return json({ error: "bad request" }, 400);
    const named = body.name != null;
    const name = String(body.name ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
    if (named && !name) return json({ error: "initials need a letter or number" }, 400);
    if (!named) {
      // anonymous "game finished" ping: only bumps the games counter
      if (await rateLimited(env, req, 3, "g:")) return json({ error: "slow down" }, 429);
      await incr(DB, "snake.games", "Snake games played");
    } else {
      if (await rateLimited(env, req, 8, "s:")) return json({ error: "slow down" }, 429);
      const checked = await scoreRun(env, body.run, body.turns);
      if (!checked) return json({ error: "run doesn't check out" }, 400);
      // Both or neither: a failed save must not use up the run, and a run can't be saved twice.
      // The daily clean-up forgets used runs only after they have expired.
      try {
        await DB.batch([
          DB.prepare("INSERT INTO hits (ip,ts) VALUES (?1,?2)").bind(checked.id, now()),
          DB.prepare("INSERT INTO scores (name,score,ts,build) VALUES (?1,?2,?3,?4)").bind(name, checked.score, now(), body.build === "py" ? "py" : "c"),
        ]);
      } catch (e) {
        if (/UNIQUE/i.test(String(e))) return json({ error: "already on the board" }, 409);
        throw e;
      }
    }
    return json({ ok: true });
  }

  return json({ error: "not found" }, 404);
}

// Every 30 min: is Ohm Training up, and how fast?
async function checkUptime(env) {
  const t0 = Date.now();
  let up = 0, ms = 0;
  try {
    const r = await fetch("https://app.ohmtraining.app/", { cf: { cacheTtl: 0 } });
    up = r.ok ? 1 : 0;
    ms = Date.now() - t0;  // before any database write, which isn't Ohm's fault
  } catch {}
  await putMetric(env.DB, { key: "ohm.up", label: "Ohm Training online", value: up });
  if (up) await putMetric(env.DB, { key: "ohm.ms", label: "Ohm Training response", unit: "ms", value: ms });
  // keep the tables small, and forget rate-limit ids after a day
  await env.DB.prepare("DELETE FROM hits WHERE ts < ?1").bind(now() - 86400).run();
  await env.DB.prepare("DELETE FROM jobs WHERE started < ?1").bind(now() - 7 * 86400).run();
  await env.DB.prepare("DELETE FROM points WHERE ts < ?1").bind(now() - 90 * 86400).run();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const www = url.hostname === "www.gokulan.uk";
    if (www || (url.hostname === "gokulan.uk" && url.protocol === "http:")) {
      url.hostname = "gokulan.uk";
      url.protocol = "https:";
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
