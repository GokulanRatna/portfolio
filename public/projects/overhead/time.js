// Time is seconds since 1942-01-01 00:00 UTC, the same epoch the data files use (as day + seconds).
export const EPOCH = Date.UTC(1942, 0, 1);
export const DAY = 86400;
export const fromMs = (ms) => (ms - EPOCH) / 1000;
export const toMs = (t) => EPOCH + t * 1000;
export const yearStart = (y) => fromMs(Date.UTC(y, 0, 1));
export const split = (t) => { const day = Math.floor(t / DAY); return [day, t - day * DAY]; };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n) => String(n).padStart(2, "0");

/** {date: "1957 Oct 04", clock: "19:28:34"}, written the way GCAT writes dates. */
export function stamp(t) {
  const d = new Date(toMs(t));
  return {
    date: `${d.getUTCFullYear()} ${MON[d.getUTCMonth()]} ${two(d.getUTCDate())}`,
    clock: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`,
  };
}

/** Index of the first value in a sorted array that is greater than x: "how many happened by x". */
export function countTo(sorted, x) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] <= x) lo = mid + 1; else hi = mid; }
  return lo;
}

/**
 * The pile: one slab per year from `first` to the year of `end`, each as tall as its launch count (with a floor so
 * quiet years can still be grabbed). Returns the slabs and two maps between pixels and time.
 */
export function pile(perYear, first, end, height, floor = 6) {
  const last = new Date(toMs(end)).getUTCFullYear();
  const total = (y) => perYear.get(y)?.total ?? 0;
  const years = [];
  for (let y = first; y <= last; y++) years.push(y);
  floor = Math.min(floor, 0.5 * height / years.length);   // never ask for more than half the height in floors
  const raw = years.map((y) => Math.max(total(y), 1));
  const sum = raw.reduce((a, b) => a + b, 0);
  // Scale so the tallest pile fits, then lift thin slabs to the floor and rescale the rest.
  const lifted = raw.map((n) => Math.max(n / sum * height, floor));
  const thin = lifted.filter((h) => h === floor).length;
  const rest = lifted.filter((h) => h > floor).reduce((a, b) => a + b, 0);
  const k = rest > 0 ? (height - floor * thin) / rest : 1;
  let y0 = 0;
  const slabs = years.map((year, i) => {
    const h = lifted[i] === floor ? floor : lifted[i] * k;
    const s = { year, y0, y1: y0 + h, t0: yearStart(year), t1: year === last ? end : yearStart(year + 1), ...perYear.get(year) };
    y0 += h;
    return s;
  });
  const clampT = (t) => Math.min(Math.max(t, slabs[0].t0), end);
  return {
    slabs,
    yToT(y) {
      const s = slabs.find((x) => y < x.y1) ?? slabs.at(-1);
      const f = Math.min(Math.max((y - s.y0) / (s.y1 - s.y0), 0), 1);
      return clampT(s.t0 + f * (s.t1 - s.t0));
    },
    tToY(t) {
      t = clampT(t);
      const s = slabs.find((x) => t < x.t1) ?? slabs.at(-1);
      return s.y0 + (t - s.t0) / (s.t1 - s.t0) * (s.y1 - s.y0);
    },
  };
}
