// The Python build: the same game as snake.c, ported to public/snake.py, run in the browser by
// MicroPython (webassembly). This adapter loads that runtime on demand — nobody downloads the
// ~560 KB unless they choose to play the Python version — and hands the shared shell an engine.
// Pixels never cross the language boundary: snake.py draws into one bytearray whose address in
// the MicroPython heap is fixed (its GC doesn't move objects), so JS reads the frame zero-copy.
import { mountSnakeCore, bindDpad } from '/snakecore.js';

export function mountSnakePy(canvas, { onBoot, ...opts } = {}) {
  let mp, addr, reset, steer, tick, score, draw;
  const engine = {
    deferLoad: true,
    idleText: 'Tap to load the Python build (≈ 231 KB)',
    loadingText: 'Starting the Python engine…',
    async load() {
      const started = performance.now();
      const { loadMicroPython } = await import('/mpy/micropython.mjs');
      const [runtime, source] = await Promise.all([
        loadMicroPython({ url: '/mpy/micropython.wasm' }),
        fetch('/snake.py').then((r) => { if (!r.ok) throw new Error('snake.py ' + r.status); return r.text(); }),
      ]);
      mp = runtime;
      mp.runPython(source);
      // A browser-only helper (kept out of snake.py so it still runs under plain CPython for tests).
      mp.runPython('import uctypes\ndef _fb_addr():\n    return uctypes.addressof(FB)\n');
      const g = mp.globals;
      reset = g.get('reset'); steer = g.get('steer'); tick = g.get('tick');
      score = g.get('score'); draw = g.get('draw');
      addr = g.get('_fb_addr')();
      // The real wake time on this device: download + compile + first run of snake.py.
      onBoot?.(performance.now() - started);
    },
    reset: (seed) => reset(seed),
    steer: (dir) => !!steer(dir),
    tick: () => !!tick(),
    score: () => score(),
    pixels: (best) => {
      draw(best);
      // Rebuild the view each frame: growing the Python heap would detach the old buffer.
      return new Uint8Array(mp._module.HEAPU8.buffer, addr, 250000);
    },
  };
  return mountSnakeCore(canvas, { ...opts, engine });
}

export { bindDpad };
