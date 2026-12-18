// cc -fsanitize=address,undefined: includes the game so it can check the insides.
#include "snake.c"
#include <assert.h>
#include <stdio.h>

static int brute_bit_itself(void) {
  for (int i = 7; i < length; i++) if (overlap(*part(0), PART, *part(i), PART)) return 1;
  return 0;
}
static unsigned bot;
static int roll(int n) { bot = bot * 1103515245u + 12345u; return (int)((bot >> 16) % (unsigned)n); }

// How many ticks (up to 12) could we go this way with the predator giving chase?
static int safe_for(int d) {
  Point h = *part(0), q = predator;
  for (int s = 1; s <= 12; s++) {
    h.x += STEP[d].x; h.y += STEP[d].y;
    q.x += toward(q.x, h.x, 5); q.y += toward(q.y, h.y, 5);  // assume it's quicker than it is
    if (h.x < LO || h.y < LO || h.x > HI || h.y > HI || overlap(h, PART, q, PART)) return s - 1;
    for (int i = 7; i < length - s; i++) if (overlap(h, PART, *part(i), PART)) return s - 1;
  }
  return 12;
}
static int choose(int since_turn) {
  if (since_turn < 5) return dir;  // a tighter U-turn than this bites
  Point h = *part(0), goal = has_power ? power : food;
  int pick_dir = dir, least = 1 << 30;
  for (int d = 0; d < 4; d++) {
    if ((d ^ dir) == 2) continue;
    int nx = h.x + 5 + STEP[d].x - goal.x, ny = h.y + 5 + STEP[d].y - goal.y;
    int cost = (12 - safe_for(d)) * 1000 + (nx < 0 ? -nx : nx) + (ny < 0 ? -ny : ny) + (d != dir);
    if (cost < least) least = cost, pick_dir = d;
  }
  return pick_dir;
}

typedef struct { int tick, dir; } Turn;
static Turn tape[200000];

int main(void) {
  // Straight ahead from x=50 hits the wall at 475 on tick 86.
  snake_reset(7);
  int t = 1;
  while (snake_tick()) t++;
  assert(t == 86 && snake_steer(0) == 0 && snake_tick() == 0);

  snake_reset(7);
  assert(!snake_steer(3) && !snake_steer(1) && !snake_steer(-1) && !snake_steer(4));
  assert(snake_steer(0) && !snake_steer(2) && snake_steer(3) && !snake_steer(0));

  snake_draw(-1);  // a corrupt saved best must not read outside the font

  static const int hunger[][2] = {{190, 2}, {200, 3}, {490, 3}, {500, 4}};
  for (int i = 0; i < 4; i++) {
    snake_reset(7); points = hunger[i][0]; snake_tick();
    assert(predator.x == 450 - hunger[i][1] && predator.y == 450 - hunger[i][1]);
  }

  // A food-chasing player, 150 games: the fast collision check must agree with the slow one,
  // and replaying the recorded turns must reach the same score on the same tick.
  long ticks = 0, total = 0; int best = 0, longest = 0, bites = 0;
  for (unsigned seed = 0; seed < 150; seed++) {
    bot = seed * 77 + 1;
    int n = 0, at = 0, turned = 0;
    snake_reset(seed);
    for (int alive = 1; alive && at < 20000; at++) {
      int want = roll(200) == 0 ? roll(4) : choose(at - turned);  // mostly sensible, now and then rash
      if (snake_steer(want)) tape[n++] = (Turn){at, want}, turned = at;
      alive = snake_tick();
      assert(bit_itself() == brute_bit_itself());
      bites += !alive && brute_bit_itself();
      assert(points % 10 == 0);
      if (at % 64 == 0) {
        int sum = 0;
        for (int y = 0; y < GRID; y++) for (int x = 0; x < GRID; x++) sum += count[y][x];
        assert(sum == length);
        snake_draw(best);
      }
    }
    int score = snake_score(), again = 0, next = 0;
    if (score > best) best = score;
    if (length > longest) longest = length;
    ticks += at; total += score;
    snake_reset(seed);
    for (int alive = 1; alive && again < 20000; again++) {
      while (next < n && tape[next].tick == again) assert(snake_steer(tape[next++].dir));
      alive = snake_tick();
    }
    assert(again == at && snake_score() == score && next == n);
  }
  printf("150 games, %ld ticks, best %d, mean %ld, longest %d, bit itself %d times\n", ticks, best, total / 150, longest, bites);
  assert(bites > 20 && best >= 200);  // otherwise the bot never reached the interesting parts
}
