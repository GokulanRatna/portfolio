// Snake, with a predator. The whole game: rules, random numbers, collision and drawing.
// No libc, no floats, no allocation. The same seed and the same turns always give the same
// game, so the server can replay a run and work out the score for itself.
#include "snake.h"

enum {
  CELL = 5,               // the snake moves 5px a tick, so its parts sit on a 5px grid
  PART = 20, ITEM = 10,   // sizes in pixels
  LO = 5, HI = 475,       // where a 20px square may go inside the wall
  GRID = SIZE / CELL,
  MAX = 8192,             // longest body; a power of two so the ring index can wrap with &
};

typedef struct { int x, y; } Point;
static const Point STEP[4] = {{0, -CELL}, {CELL, 0}, {0, CELL}, {-CELL, 0}};  // up right down left

static Point body[MAX], predator, food, power;
static unsigned char count[GRID][GRID];  // how many body parts start on each grid square
static unsigned char pixels[SIZE * SIZE];
static int head, length, growth, dir, turns[2], queued;
static int has_power, countdown, boost, points, chomp, over;
static unsigned rng;

static Point *part(int i) { return &body[(head + i) & (MAX - 1)]; }
static unsigned char *square(Point p) { return &count[p.y / CELL][p.x / CELL]; }

static int overlap(Point a, int as, Point b, int bs) {
  return a.x < b.x + bs && a.x + as > b.x && a.y < b.y + bs && a.y + as > b.y;
}

static int pick(int n) {  // xorshift32
  rng ^= rng << 13; rng ^= rng >> 17; rng ^= rng << 5;
  return (int)(rng % (unsigned)n);
}

static int on_body(Point p, int size) {
  for (int i = 0; i < length; i++) if (overlap(*part(i), PART, p, size)) return 1;
  return 0;
}

static Point spawn(const Point *other) {
  Point p;
  int tries = 1000;  // on a nearly full board, settle for an awkward spot over looping forever
  do { p.x = 5 + pick(481); p.y = 5 + pick(481); }
  while (--tries && (on_body(p, ITEM) || overlap(predator, PART, p, ITEM) ||
                     (other && overlap(*other, ITEM, p, ITEM))));
  return p;
}

// Two 20px squares on the 5px grid overlap only if they're within 3 squares of each other,
// so look at 49 counts instead of the whole body. The 7 parts behind the head always touch it
// on a tight turn and don't count.
static int bit_itself(void) {
  Point h = *part(0);
  int near = 0;
  for (int y = h.y / CELL - 3; y <= h.y / CELL + 3; y++)
    for (int x = h.x / CELL - 3; x <= h.x / CELL + 3; x++)
      if (x >= 0 && y >= 0 && x < GRID && y < GRID) near += count[y][x];
  for (int i = 0; i < 7 && i < length; i++) near -= overlap(h, PART, *part(i), PART);
  return near > 0;
}

void snake_reset(unsigned seed) {
  for (int y = 0; y < GRID; y++) for (int x = 0; x < GRID; x++) count[y][x] = 0;
  rng = seed ? seed : 1;  // xorshift can't leave zero
  head = 0; length = 1; growth = 0; dir = 1; queued = 0;
  has_power = boost = points = chomp = over = 0;
  body[0] = (Point){50, 50};
  ++*square(body[0]);
  predator = (Point){450, 450};
  food = spawn(0);
  countdown = 200 + pick(301);
}

// Returns 1 if the turn was accepted. Two can wait, so a quick U-turn works.
int snake_steer(int d) {
  if (over || d < 0 || d > 3 || queued == 2) return 0;
  int last = queued ? turns[queued - 1] : dir;
  if ((last ^ d) % 2 == 0) return 0;  // same way or straight back
  turns[queued++] = d;
  return 1;
}

static int move(void) {
  Point h = {part(0)->x + STEP[dir].x, part(0)->y + STEP[dir].y};
  if (h.x < LO || h.y < LO || h.x > HI || h.y > HI) return 0;
  if (growth && length < MAX) { growth--; length++; }
  else --*square(*part(length - 1));
  head = (head - 1) & (MAX - 1);
  *part(0) = h;
  ++*square(h);
  if (bit_itself() || overlap(h, PART, predator, PART)) return 0;
  if (overlap(h, PART, food, ITEM)) {
    growth += 8; points += 10;
    food = spawn(has_power ? &power : 0);
  }
  if (has_power && overlap(h, PART, power, ITEM)) { has_power = 0; boost = 50; points += 50; }
  return 1;
}

static int toward(int from, int to, int speed) {
  int gap = to - from;
  return gap > speed ? speed : gap < -speed ? -speed : gap;
}

// One tenth of a second. Returns 0 once the game is over.
int snake_tick(void) {
  if (over) return 0;
  if (queued) { dir = turns[0]; turns[0] = turns[1]; queued--; }
  int steps = boost ? 2 : 1;
  if (boost) boost--;
  while (steps--) if (!move()) return over = 1, 0;

  int speed = points < 200 ? 2 : points < 500 ? 3 : 4;  // it gets hungrier; you move at 5
  Point h = *part(0);
  predator.x += toward(predator.x, h.x, speed);
  predator.y += toward(predator.y, h.y, speed);
  chomp = !chomp;
  if (overlap(h, PART, predator, PART)) return over = 1, 0;
  if (--countdown == 0) { power = spawn(&food); has_power = 1; countdown = 200 + pick(301); }
  return 1;
}

int snake_score(void) { return points; }

// ---- drawing: one byte per pixel, each a palette number from snake.h

static void box(int x, int y, int w, int h, int colour) {
  for (int j = y; j < y + h; j++) for (int i = x; i < x + w; i++) pixels[j * SIZE + i] = (unsigned char)colour;
}

static void digits(int x, int n, int right) {  // 3x5 digits, five rows of three bits each
  static const unsigned short font[10] = {075557, 026227, 071747, 071717, 055711, 074717, 074757, 071111, 075757, 075717};
  int width = 1;
  if (n < 0) n = 0;
  for (int m = n; m >= 10; m /= 10) width++;
  if (!right) x += (width - 1) * 16;
  else x -= 12;
  do {
    for (int b = 0; b < 15; b++)
      if (font[n % 10] >> (14 - b) & 1) box(x + b % 3 * 4, 14 + b / 3 * 4, 4, 4, WHITE);
    x -= 16;
  } while (n /= 10);
}

const unsigned char *snake_draw(int best) {
  box(0, 0, SIZE, SIZE, WHITE);
  box(5, 5, SIZE - 10, SIZE - 10, BLACK);
  for (int i = length - 1; i >= 0; i--) box(part(i)->x, part(i)->y, PART, PART, GREEN);

  Point h = *part(0), f = {STEP[dir].x / CELL, STEP[dir].y / CELL};  // f points forwards
  int cx = h.x + 10, cy = h.y + 10;
  for (int side = -5; side <= 5; side += 10)
    box(cx + f.x * 4 - f.y * side - 2, cy + f.y * 4 + f.x * side - 2, 4, 4, WHITE);
  box(cx + f.x * 8 - 1, cy + f.y * 8 - 1, 2, 2, RED);

  box(food.x, food.y, ITEM, ITEM, RED);
  if (has_power) box(power.x, power.y, ITEM, ITEM, CYAN);

  int tx = h.x - predator.x, ty = h.y - predator.y;
  for (int y = -10; y < 10; y++) for (int x = -10; x < 10; x++) {
    if (x * x + y * y > 100) continue;
    long long ahead = x * tx + y * ty, aside = x * ty - y * tx;
    if (chomp && ahead > 0 && aside * aside * 100 < ahead * ahead * 18) continue;  // the open mouth
    pixels[(predator.y + 10 + y) * SIZE + predator.x + 10 + x] = BLUE;
  }
  digits(14, points, 0);
  digits(SIZE - 14, best, 1);
  return pixels;
}
