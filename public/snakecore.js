// Shared game shell for both Snake builds. It owns input, the overlay, the tick loop,
// resizing and the run record for the leaderboard. The engine it is given decides HOW the
// game runs: snake.js wraps the C/WebAssembly build, snakepy.js the Python/MicroPython one.
// An engine provides: deferLoad, idleText, loadingText, load(), reset(seed), steer(dir)->bool,
// tick()->alive, score()->int, pixels(best)->Uint8Array(250000) of palette indices.
const directions = { up: 0, right: 1, down: 2, left: 3 };
const PALETTE = new Uint32Array(new Uint8Array(
  [0,0,0,255, 255,255,255,255, 0,128,0,255, 255,0,0,255, 0,255,255,255, 0,0,255,255]).buffer);
const keys = {
  arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
};
const controls = new WeakMap();

export function mountSnakeCore(canvas, { engine, onScore, onGameOver, onState } = {}) {
  const ctx = canvas.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const originalTab = canvas.getAttribute('tabindex');
  const touchAction = canvas.style.touchAction;
  const sizing = {};
  for (const prop of ['contain', 'containIntrinsicSize', 'aspectRatio'])
    sizing[prop] = canvas.style[prop];
  canvas.style.contain = 'size';
  canvas.style.containIntrinsicSize = '500px';
  if (getComputedStyle(canvas).aspectRatio === 'auto') canvas.style.aspectRatio = '1';
  canvas.tabIndex = 0;
  canvas.style.touchAction = 'none';

  let state = engine.deferLoad ? 'idle' : 'loading';
  let best = 0, frame, last, elapsed = 0, overlayTime = 0;
  let loaded = false, loadPromise = null, starting = false, away = false;
  let score = 0, ticks = 0, turns = [], run = null;
  const screen = new OffscreenCanvas(500, 500), screenCtx = screen.getContext('2d');
  const image = screenCtx.createImageData(500, 500), dots = new Uint32Array(image.data.buffer);
  try { best = Math.max(0, Number(localStorage.getItem('snake.best')) || 0); }
  catch { /* Storage may be disabled. */ }

  async function newRun() {
    try {
      const r = await fetch('/api/snake/run', { signal: AbortSignal.timeout(3000) });
      if (r.ok) return await r.json();
    } catch { /* Play unranked. */ }
    return { seed: Math.floor(Math.random() * 2 ** 32), run: null };
  }

  function steer(name) {
    if (state !== 'running' || !Object.hasOwn(directions, name)) return;
    const turn = directions[name];
    if (engine.steer(turn)) turns.push(ticks, turn);
  }

  function scored(now) {
    score = now;
    if (score > best) {
      best = score;
      try { localStorage.setItem('snake.best', String(best)); }
      catch { /* Keep the session best. */ }
    }
    onScore?.(score);
  }

  function end() {
    state = 'over';
    onState?.('over');  // end() sets state directly, so tell the page itself
    overlayTime = 0;
    onGameOver?.(score, run && { run, turns });
  }

  function tick() {
    const alive = engine.tick();
    ticks++;
    const now = engine.score();
    if (now !== score) scored(now);
    if (!alive) end();
  }

  function draw() {
    if (loaded) {
      const pixels = engine.pixels(best);
      for (let i = 0; i < pixels.length; i++) dots[i] = PALETTE[pixels[i]];
      screenCtx.putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(screen, 0, 0);
    } else {
      ctx.fillStyle = 'black';
      ctx.fillRect(0, 0, 500, 500);
    }
    if (state === 'running') return;
    ctx.save();
    ctx.textAlign = 'center';
    if (!motion.matches) ctx.globalAlpha = 0.5 + 0.5 * Math.min(1, overlayTime / 250);
    if (state === 'over' || state === 'paused') {
      ctx.font = 'bold 36px sans-serif';
      ctx.fillStyle = state === 'paused' ? 'yellow' : 'red';
      ctx.fillText(state === 'paused' ? 'PAUSED' : 'Game Over', 250, 240);
    }
    ctx.fillStyle = 'white';
    ctx.font = '24px sans-serif';
    const prompt = state === 'loading' ? (engine.loadingText || 'Loading…')
      : state === 'idle' ? (engine.idleText || 'Press Space / tap to play')
      : state === 'broken' ? 'This build couldn’t load. Try reloading.'
      : state === 'ready' ? 'Press Space / tap to play'
      : state === 'paused' ? 'Press P / tap to resume' : 'Press R / tap to restart';
    ctx.fillText(prompt, 250, state === 'over' || state === 'paused' ? 280 : 258);
    ctx.restore();
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!width || !height) return;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(width / 500, 0, 0, height / 500, 0, 0);
    draw();
  }

  function animate(now) {
    const delta = Math.max(0, Math.min(now - last, 250));
    last = now;
    if (state === 'running') {
      elapsed += delta;
      while (elapsed >= 100 && state === 'running') {
        elapsed -= 100;
        tick();
        draw();
      }
    } else {
      overlayTime += delta;
      draw();
    }
    if (state === 'running' || (state !== 'destroyed' && !motion.matches && overlayTime < 250))
      frame = requestAnimationFrame(animate);
  }

  function change(next) {
    cancelAnimationFrame(frame);
    state = next;
    onState?.(next);
    overlayTime = 0;
    last = performance.now();
    draw();
    frame = requestAnimationFrame(animate);
  }

  // Load the engine once. For the C build this runs at mount; for Python it waits for the
  // first start(), so nobody downloads the runtime unless they ask to play it.
  function ensureLoaded() {
    if (loaded) return Promise.resolve();
    if (!loadPromise) {
      if (state !== 'running') change('loading');
      loadPromise = Promise.resolve().then(() => engine.load()).then(() => {
        if (state === 'destroyed') return;
        loaded = true;
        engine.reset(1);
        if (state === 'loading') change('ready');
      }, () => { if (state !== 'destroyed') change('broken'); });
    }
    return loadPromise;
  }

  async function start() {
    if (state === 'destroyed') return;
    canvas.focus({ preventScroll: true });
    if (state === 'paused') return change('running');
    if (!loaded) {
      if (state === 'broken') return;
      await ensureLoaded();
      if (state === 'destroyed' || state === 'broken') return;
    }
    if ((state !== 'ready' && state !== 'over') || starting) return;
    starting = true;
    away = false;
    const next = await newRun();
    starting = false;
    if (state !== 'ready' && state !== 'over') return;
    engine.reset(next.seed);
    run = next.run;
    score = ticks = elapsed = 0;
    turns = [];
    change('running');
    onScore?.(0);
    if (away) pause();  // they left while the run was being set up
  }

  function pause() {
    if (state === 'running') change('paused');
  }

  function leave() {
    away = true;
    pause();
  }

  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (Object.hasOwn(keys, key) && state === 'running') steer(keys[key]);
    else if (key === ' ') { if (state !== 'running') start(); }
    else if (key === 'p' && !event.repeat && state === 'running') pause();
    else if (key === 'p' && !event.repeat && state === 'paused') start();
    else if (key === 'r' && !event.repeat && loaded) {
      if (state === 'running' || state === 'paused') change('ready');
      start();
    } else return;
    event.preventDefault();
  }

  let pointer;
  function down(event) {
    if (!event.isPrimary) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(event.pointerId);
    pointer = event;
  }

  function up(event) {
    if (!pointer || pointer.pointerId !== event.pointerId) return;
    const dx = event.clientX - pointer.clientX, dy = event.clientY - pointer.clientY;
    pointer = null;
    if (Math.hypot(dx, dy) < 12) start();
    else steer(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left')
      : (dy > 0 ? 'down' : 'up'));
  }

  const observer = new ResizeObserver(resize);
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  canvas.addEventListener('keydown', keydown, options);
  canvas.addEventListener('pointerdown', down, options);
  canvas.addEventListener('pointerup', up, options);
  window.addEventListener('resize', resize, options);
  window.addEventListener('blur', leave, options);

  function destroy() {
    state = 'destroyed';
    controls.delete(game);
    cancelAnimationFrame(frame);
    observer.disconnect();
    listeners.abort();
    Object.assign(canvas.style, sizing, { touchAction });
    if (originalTab === null) canvas.removeAttribute('tabindex');
    else canvas.setAttribute('tabindex', originalTab);
  }

  const game = { start, pause: leave, destroy };
  controls.set(game, { steer, canvas, options });
  resize();
  observer.observe(canvas);
  onState?.(state);  // 'idle' (deferred) or 'loading' (eager), so the page can label the panel
  if (!engine.deferLoad) ensureLoaded();
  else draw();  // show the "tap to load" overlay
  return game;
}

export function bindDpad(rootEl, game) {
  const { steer, canvas, options } = controls.get(game);
  function press(event) {
    const button = event.target.closest('[data-dir]');
    if (!button || !rootEl.contains(button)) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    steer(button.dataset.dir);
  }
  rootEl.addEventListener('click', press, options);
  return () => rootEl.removeEventListener('click', press);
}
