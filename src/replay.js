// Play a recorded run again from its seed and return the score it really earns.
export const MAX_TICKS = 36_000;  // an hour of play
export function replay(module, seed, turns) {
  const game = new WebAssembly.Instance(module).exports;
  game.snake_reset(seed);
  let next = 0;
  for (let tick = 0; tick < MAX_TICKS; tick++) {
    while (next < turns.length && turns[next] === tick) {
      if (!game.snake_steer(turns[next + 1])) return null;  // a turn the game would have refused
      next += 2;
    }
    if (!game.snake_tick()) return next === turns.length ? game.snake_score() : null;
  }
  return null;
}
