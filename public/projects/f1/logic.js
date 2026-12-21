// Pure helpers for the F1 page: no DOM, no WebGL, so they can be tested in Node.

/** Centre the track and scale it to fit `size` world units; z is lifted by `lift`. */
export function frame(points, size = 100, lift = 4) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity;
  for (const [x, y, z] of points) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
  }
  const span = Math.max(maxX - minX, maxY - minY) || 1, k = size / span;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  // Screen-friendly axes: x right, y up (height), z towards the viewer.
  return ([x, y, z]) => [(x - cx) * k, (z - minZ) * k * lift, -(y - cy) * k];
}

/** Position of a car at time t (tenths of a second), interpolated; null before or after its data. */
export function at(p, t, hold = 30) {
  if (!p.length || t < p[0][0] || t > p[p.length - 1][0] + hold) return null;
  if (t >= p[p.length - 1][0]) return p[p.length - 1].slice(1);   // between the last sample and the flag
  let lo = 0, hi = p.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; (p[mid][0] <= t ? (lo = mid) : (hi = mid)); }
  const a = p[lo], b = p[hi], f = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
}

/** Race-control messages visible at time t: each stays up for `hold` tenths. Newest last, at most 2. */
export function subtitles(messages, t, hold = 50) {
  return messages.filter((m) => m.t <= t && t < m.t + hold).slice(-2).map((m) => m.text);
}

/** "YELLOW IN TRACK SECTOR 2" -> "Yellow in track sector 2", keeping car numbers and short codes. */
export function sentence(text) {
  const short = text.trim()
    .replace(/\s+(TIMED AT )?\(?\d{1,2}:\d{2}:\d{2}\)?$/, "")                 // the clock time race control adds
    .replace(/^FIA STEWARDS: /, "")
    .replace(/^CAR \d+ \((\w{3})\) TIME [\d:.]+ DELETED - TRACK LIMITS AT TURN (\d+) LAP (\d+)$/, "\u0001$1: LAP $3 TIME DELETED, TRACK LIMITS AT TURN $2")
    .replace(/^(.*) FOR CAR \d+ \((\w{3})\)(?: - (.*))?$/, (_, what, who, why) => `\u0001${who}: ${what}${why ? ", " + why : ""}`)
    .replace(/\b(?:CARS? )?(\d+) \((\w{3})\)/g, "\u0001$2")
    .replace(/ - /g, ", ");
  const words = short.split(/\s+/).map((w) => ((/^\(?[A-Z]{2,}[,.;)]?$/.test(w) || w === "A") && !/^(DRS|VSC|SC|DNF|FIA)[,.;]?$/.test(w) ? w.toLowerCase() : w));
  const s = words.join(" ").replace(/\u0001/g, "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Tenths of a second as m:ss. */
export function clock(tenths) {
  const s = Math.max(0, Math.floor(tenths / 10));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}



/** Sort a table of objects by key, descending, ties broken by name. */
export function rank(rows, key) {
  return [...rows].sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1) || String(a.name).localeCompare(String(b.name)));
}

/** Format integers with thin grouping: 1151 -> "1,151". */
export const n = (v) => (v == null ? "–" : Number(v).toLocaleString("en-GB"));

// Lapped cars carry a gap to the car ahead on their own lap, so show laps down instead.
export function gap(how, laps, leaderLaps) {
  if (how && how.startsWith("+") && laps && leaderLaps && laps < leaderLaps) {
    const down = leaderLaps - laps;
    return `+${down} lap${down > 1 ? "s" : ""}`;
  }
  return how ?? "";
}
