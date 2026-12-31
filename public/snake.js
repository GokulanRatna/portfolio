// The C build: /snake in the repository, compiled to snake.wasm (under 5 KB). This adapter
// hands the shared shell (snakecore.js) an engine that calls straight into the WebAssembly.
import { mountSnakeCore, bindDpad } from '/snakecore.js';

const wasmReady = fetch('/snake.wasm').then((r) => {
  if (!r.ok) throw new Error('snake.wasm ' + r.status);
  return r.arrayBuffer();
}).then((bytes) => WebAssembly.instantiate(bytes)).then(({ instance }) => instance.exports);
wasmReady.catch(() => {});  // reported on the canvas

export function mountSnake(canvas, opts) {
  let wasm;
  const engine = {
    deferLoad: false,
    loadingText: 'Loading…',
    async load() { wasm = await wasmReady; },
    reset: (seed) => wasm.snake_reset(seed),
    steer: (dir) => !!wasm.snake_steer(dir),
    tick: () => !!wasm.snake_tick(),
    score: () => wasm.snake_score(),
    pixels: (best) => new Uint8Array(wasm.memory.buffer, wasm.snake_draw(best), 250000),
  };
  return mountSnakeCore(canvas, { ...opts, engine });
}

export { bindDpad };
