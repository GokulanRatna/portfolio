// Thin wrapper over the Rust core (core.wasm). No bindings generator: inputs are copied into wasm memory once,
// outputs are read as Float32Array views over that memory.
import { split } from "./time.js";

const f32 = (url) => fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url}: ${r.status}`)))).then((b) => new Float32Array(b));

async function instantiate(url) {
  const res = fetch(url);
  try { return (await WebAssembly.instantiateStreaming(res, {})).instance; }
  catch { return (await WebAssembly.instantiate(await (await fetch(url)).arrayBuffer(), {})).instance; }
}

export async function load(base = "") {
  const [core, objects, launches, gp] = await Promise.all([
    instantiate(base + "core.wasm"), f32(base + "data/objects.f32"), f32(base + "data/launches.f32"), f32(base + "data/gp.f32"),
  ]);
  const w = core.exports;
  const put = (rows, stride, set) => {
    const p = w.alloc(rows.length);
    new Float32Array(w.memory.buffer, p, rows.length).set(rows);
    set(p, rows.length / stride);
  };
  put(objects, 10, w.set_objects);
  put(launches, 12, w.set_launches);
  put(gp, 11, w.set_gp);
  const TRAIL = 32;
  const trailPtr = w.alloc(TRAIL * 3), exactPtr = w.alloc(3);
  const nObjects = objects.length / 10;

  // Views go stale if wasm memory grows, so rebuild them when the buffer changes.
  let buf = null, out = null;
  const view = () => { if (buf !== w.memory.buffer) { buf = w.memory.buffer; out = new Float32Array(buf, w.objects_out(), nObjects * 4); } return out; };

  return {
    core, objects, launches, nObjects, TRAIL,
    /** Advance to time t; returns {up, flights} where flights is a copy (stride 8). */
    step(t) {
      const [day, sec] = split(t);
      const n = w.step(day, sec);
      const k = w.flights_count();
      const flights = new Float32Array(w.memory.buffer, w.flights_out(), k * 8).slice();
      return { up: n - k, flights, positions: view() };
    },
    trail(launch) {
      w.trail(launch, TRAIL, trailPtr);
      return new Float32Array(w.memory.buffer, trailPtr, TRAIL * 3);
    },
    /** SGP4 position for one object, or null when it has no current elements. */
    exact(row, t) {
      const [day, sec] = split(t);
      return w.exact(row, day, sec, exactPtr) ? Array.from(new Float32Array(w.memory.buffer, exactPtr, 3)) : null;
    },
  };
}
