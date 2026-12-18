const directions = { up: [0, -5], down: [0, 5], left: [-5, 0], right: [5, 0] };
const keys = {
  arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
  w: 'up', s: 'down', a: 'left', d: 'right',
};
const controls = new WeakMap();
const random = count => Math.floor(Math.random() * count);
const overlaps = (a, b, size = 20, other = 20) =>
  a.x < b.x + other && a.x + size > b.x &&
  a.y < b.y + other && a.y + size > b.y;

export function mountSnake(canvas, { onScore, onGameOver } = {}) {
  const ctx = canvas.getContext('2d');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const originalTab = canvas.getAttribute('tabindex');
  const touchAction = canvas.style.touchAction;
  // Keep backing-store updates from changing the canvas's intrinsic CSS size.
  const sizing = {};
  for (const prop of ['contain', 'containIntrinsicSize', 'aspectRatio'])
    sizing[prop] = canvas.style[prop];
  canvas.style.contain = 'size';
  canvas.style.containIntrinsicSize = '500px';
  if (getComputedStyle(canvas).aspectRatio === 'auto') canvas.style.aspectRatio = '1';
  canvas.tabIndex = 0;
  canvas.style.touchAction = 'none';

  let state = 'ready', best = 0, frame, last, elapsed = 0, overlayTime = 0;
  let body, direction, turns, predator, food, power, countdown, boost, growth, score;
  try { best = Number(localStorage.getItem('snake.best')) || 0; }
  catch { /* Storage may be disabled. */ }

  function spawn(other) {
    let item;
    do {
      item = { x: 5 + random(481), y: 5 + random(481) };
    } while (body.some(part => overlaps(part, item, 20, 10)) ||
      overlaps(predator, item, 20, 10) || (other && overlaps(other, item, 10, 10)));
    return item;
  }

  function reset() {
    body = [{ x: 50, y: 50 }];
    direction = directions.right;
    turns = [];
    predator = { x: 450, y: 450, chomp: false };
    food = spawn();
    power = null;
    countdown = 200 + random(301);
    score = boost = growth = elapsed = 0;
  }

  function steer(name) {
    if (state !== 'running' || !Object.hasOwn(directions, name)) return;
    const next = directions[name];
    const previous = turns.at(-1) || direction;
    // Only perpendicular turns, one per tick, even with rapid key presses.
    if (turns.length < 2 && previous[0] !== next[0] && previous[1] !== next[1])
      turns.push(next);
  }

  function award(points) {
    score += points;
    if (score > best) {
      best = score;
      try { localStorage.setItem('snake.best', String(best)); }
      catch { /* Keep the session best. */ }
    }
    onScore?.(score);
  }

  function end() {
    state = 'over';
    overlayTime = 0;
    onGameOver?.(score);
  }

  function tick() {
    direction = turns.shift() || direction;
    // Two short steps during a boost preserve the trail and collision checks.
    const steps = boost > 0 ? 2 : 1;
    if (boost) boost--;
    for (let i = 0; i < steps; i++) {
      const head = { x: body[0].x + direction[0], y: body[0].y + direction[1] };
      if (head.x < 5 || head.y < 5 || head.x > 475 || head.y > 475) return end();
      body.unshift(head);
      if (growth) growth--;
      else body.pop();

      // Around a right angle, up to six 5px samples can overlap the head.
      if (body.some((part, index) => index >= 7 && overlaps(head, part)) ||
          overlaps(head, predator)) return end();

      if (overlaps(head, food, 20, 10)) {
        growth += 8;
        food = spawn(power);
        award(10);
      }
      if (power && overlaps(head, power, 20, 10)) {
        power = null;
        boost = 50;
        award(50);
      }
    }

    const head = body[0];
    predator.x += 2 * Math.sign(head.x - predator.x);
    predator.y += 2 * Math.sign(head.y - predator.y);
    predator.chomp = !predator.chomp;
    if (overlaps(head, predator)) return end();
    if (--countdown === 0) {
      power = spawn(food);
      countdown = 200 + random(301);
    }
  }

  function draw() {
    ctx.fillStyle = 'black';
    ctx.fillRect(0, 0, 500, 500);
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 5;
    ctx.strokeRect(2.5, 2.5, 495, 495);
    ctx.fillStyle = 'green';
    for (const part of body) ctx.fillRect(part.x, part.y, 20, 20);
    const head = body[0];
    ctx.save();
    ctx.translate(head.x + 10, head.y + 10);
    ctx.rotate(Math.atan2(direction[1], direction[0]));
    ctx.fillStyle = 'white';
    for (const y of [-5, 5]) {
      ctx.beginPath();
      ctx.arc(4, y, 2, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.fillStyle = 'red';
    ctx.fillRect(7, -1, 5, 2);
    ctx.restore();

    ctx.fillStyle = 'red';
    ctx.fillRect(food.x, food.y, 10, 10);
    if (power) {
      ctx.fillStyle = 'cyan';
      ctx.fillRect(power.x, power.y, 10, 10);
    }
    const { x, y, chomp } = predator;
    const angle = Math.atan2(head.y - y, head.x - x);
    const gap = chomp ? 0.4 : 0;
    ctx.fillStyle = 'blue';
    ctx.beginPath();
    ctx.moveTo(x + 10, y + 10);
    ctx.arc(x + 10, y + 10, 10, angle + gap, angle + Math.PI * 2 - gap);
    ctx.fill();

    ctx.fillStyle = 'white';
    ctx.font = '24px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('Score: ' + score, 12, 32);
    ctx.textAlign = 'right';
    ctx.fillText('Best: ' + best, 488, 32);
    if (state === 'running') return;
    ctx.save();
    ctx.textAlign = 'center';
    if (!motion.matches) ctx.globalAlpha = 0.5 + 0.5 * Math.min(1, overlayTime / 250);
    if (state !== 'ready') {
      ctx.font = 'bold 36px sans-serif';
      ctx.fillStyle = state === 'paused' ? 'yellow' : 'red';
      ctx.fillText(state === 'paused' ? 'PAUSED' : 'Game Over', 250, 240);
    }
    ctx.fillStyle = 'white';
    ctx.font = '24px sans-serif';
    const prompt = state === 'ready' ? 'Press Space / tap to play'
      : state === 'paused' ? 'Press P / tap to resume' : 'Press R / tap to restart';
    ctx.fillText(prompt, 250, state === 'ready' ? 258 : 280);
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
    overlayTime = 0;
    last = performance.now();
    draw();
    frame = requestAnimationFrame(animate);
  }

  function start() {
    if (state === 'destroyed') return;
    canvas.focus({ preventScroll: true });
    if (state === 'running') return;
    const fresh = state !== 'paused';
    if (fresh) reset();
    change('running');
    if (fresh) onScore?.(0);
  }

  function pause() {
    if (state === 'running') change('paused');
  }

  function keydown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (Object.hasOwn(keys, key) && state === 'running') steer(keys[key]);
    else if (key === ' ') { if (state !== 'running') start(); }
    else if (key === 'p' && !event.repeat && state === 'running') pause();
    else if (key === 'p' && !event.repeat && state === 'paused') start();
    else if (key === 'r' && !event.repeat) {
      state = 'ready';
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
  window.addEventListener('blur', pause, options);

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

  const game = { start, pause, destroy };
  controls.set(game, { steer, canvas, options });
  reset();
  resize();
  observer.observe(canvas);
  change('ready');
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
