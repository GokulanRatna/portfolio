# Snake, with a predator. A line-for-line port of snake/snake.c.
# Runs unchanged under CPython 3 and MicroPython: no imports, only builtins.
# The same seed and the same turns give the same game as the C build, bit for bit.

SIZE = 500
BLACK = 0
WHITE = 1
GREEN = 2
RED = 3
CYAN = 4
BLUE = 5

CELL = 5
PART = 20
ITEM = 10
LO = 5
HI = 475
GRID = SIZE // CELL
MAX = 8192
M32 = 0xFFFFFFFF

STEP_X = (0, CELL, 0, -CELL)  # up right down left
STEP_Y = (-CELL, 0, CELL, 0)

FB = bytearray(SIZE * SIZE)

bx = [0] * MAX
by = [0] * MAX
count = [0] * (GRID * GRID)
turns = [0, 0]

px = 450
py = 450
fx = 0
fy = 0
wx = 0
wy = 0
head = 0
length = 1
growth = 0
dir = 1
queued = 0
has_power = 0
countdown = 0
boost = 0
points = 0
chomp = 0
over = 0
rng = 1


def overlap(ax, ay, asz, cx, cy, bsz):
    return ax < cx + bsz and ax + asz > cx and ay < cy + bsz and ay + asz > cy


def pick(n):  # xorshift32, every step masked to 32 bits
    global rng
    rng ^= (rng << 13) & M32
    rng &= M32
    rng ^= rng >> 17
    rng ^= (rng << 5) & M32
    rng &= M32
    return rng % n


def on_body(x, y, size):
    for i in range(length):
        k = (head + i) & (MAX - 1)
        if overlap(bx[k], by[k], PART, x, y, size):
            return 1
    return 0


def spawn(other):  # other is None or an (x, y) tuple
    tries = 1000
    while True:
        x = 5 + pick(481)
        y = 5 + pick(481)
        tries -= 1
        if not (tries and (on_body(x, y, ITEM) or overlap(px, py, PART, x, y, ITEM) or
                           (other is not None and overlap(other[0], other[1], ITEM, x, y, ITEM)))):
            break
    return (x, y)


def bit_itself():
    k0 = head & (MAX - 1)
    hx = bx[k0]
    hy = by[k0]
    near = 0
    for y in range(hy // CELL - 3, hy // CELL + 4):
        for x in range(hx // CELL - 3, hx // CELL + 4):
            if x >= 0 and y >= 0 and x < GRID and y < GRID:
                near += count[y * GRID + x]
    i = 0
    while i < 7 and i < length:
        k = (head + i) & (MAX - 1)
        if overlap(hx, hy, PART, bx[k], by[k], PART):
            near -= 1
        i += 1
    return near > 0


def reset(seed):
    global rng, head, length, growth, dir, queued
    global has_power, boost, points, chomp, over
    global px, py, fx, fy, wx, wy, countdown
    for i in range(GRID * GRID):
        count[i] = 0
    rng = (seed & M32) if (seed & M32) else 1
    head = 0
    length = 1
    growth = 0
    dir = 1
    queued = 0
    has_power = 0
    boost = 0
    points = 0
    chomp = 0
    over = 0
    bx[0] = 50
    by[0] = 50
    count[(50 // CELL) * GRID + 50 // CELL] += 1
    px = 450
    py = 450
    fx, fy = spawn(None)
    countdown = 200 + pick(301)


def steer(d):
    global queued
    if over or d < 0 or d > 3 or queued == 2:
        return 0
    last = turns[queued - 1] if queued else dir
    if (last ^ d) % 2 == 0:
        return 0
    turns[queued] = d
    queued += 1
    return 1


def move():
    global head, length, growth, points, boost, has_power, fx, fy
    k0 = head & (MAX - 1)
    hx = bx[k0] + STEP_X[dir]
    hy = by[k0] + STEP_Y[dir]
    if hx < LO or hy < LO or hx > HI or hy > HI:
        return 0
    if growth and length < MAX:
        growth -= 1
        length += 1
    else:
        kt = (head + length - 1) & (MAX - 1)
        count[(by[kt] // CELL) * GRID + bx[kt] // CELL] -= 1
    head = (head - 1) & (MAX - 1)
    bx[head] = hx
    by[head] = hy
    count[(hy // CELL) * GRID + hx // CELL] += 1
    if bit_itself() or overlap(hx, hy, PART, px, py, PART):
        return 0
    if overlap(hx, hy, PART, fx, fy, ITEM):
        growth += 8
        points += 10
        fx, fy = spawn((wx, wy) if has_power else None)
    if has_power and overlap(hx, hy, PART, wx, wy, ITEM):
        has_power = 0
        boost = 50
        points += 50
    return 1


def toward(frm, to, speed):
    gap = to - frm
    if gap > speed:
        return speed
    if gap < -speed:
        return -speed
    return gap


def tick():
    global over, dir, queued, boost, px, py, chomp, countdown, has_power, wx, wy
    if over:
        return 0
    if queued:
        dir = turns[0]
        turns[0] = turns[1]
        queued -= 1
    steps = 2 if boost else 1
    if boost:
        boost -= 1
    while steps:
        steps -= 1
        if not move():
            over = 1
            return 0

    speed = 2 if points < 200 else (3 if points < 500 else 4)
    k0 = head & (MAX - 1)
    hx = bx[k0]
    hy = by[k0]
    px += toward(px, hx, speed)
    py += toward(py, hy, speed)
    chomp = 0 if chomp else 1
    if overlap(hx, hy, PART, px, py, PART):
        over = 1
        return 0
    countdown -= 1
    if countdown == 0:
        wx, wy = spawn((fx, fy))
        has_power = 1
        countdown = 200 + pick(301)
    return 1


def score():
    return points


# ---- drawing: one byte per pixel, each a palette number

def box(x, y, w, h, colour):
    row = bytes([colour]) * w
    for j in range(y, y + h):
        o = j * SIZE + x
        FB[o:o + w] = row


FONT = (0o75557, 0o26227, 0o71747, 0o71717, 0o55711, 0o74717, 0o74757, 0o71111, 0o75757, 0o75717)


def digits(x, n, right):
    width = 1
    if n < 0:
        n = 0
    m = n
    while m >= 10:
        width += 1
        m //= 10
    if not right:
        x += (width - 1) * 16
    else:
        x -= 12
    while True:
        f = FONT[n % 10]
        for b in range(15):
            if (f >> (14 - b)) & 1:
                box(x + b % 3 * 4, 14 + b // 3 * 4, 4, 4, WHITE)
        x -= 16
        n //= 10
        if not n:
            break


def draw(best):
    box(0, 0, SIZE, SIZE, WHITE)
    box(5, 5, SIZE - 10, SIZE - 10, BLACK)
    for i in range(length - 1, -1, -1):
        k = (head + i) & (MAX - 1)
        box(bx[k], by[k], PART, PART, GREEN)

    k0 = head & (MAX - 1)
    hx = bx[k0]
    hy = by[k0]
    ffx = STEP_X[dir] // CELL
    ffy = STEP_Y[dir] // CELL
    cx = hx + 10
    cy = hy + 10
    for side in (-5, 5):
        box(cx + ffx * 4 - ffy * side - 2, cy + ffy * 4 + ffx * side - 2, 4, 4, WHITE)
    box(cx + ffx * 8 - 1, cy + ffy * 8 - 1, 2, 2, RED)

    box(fx, fy, ITEM, ITEM, RED)
    if has_power:
        box(wx, wy, ITEM, ITEM, CYAN)

    tx = hx - px
    ty = hy - py
    blue = bytes([BLUE])
    for y in range(-10, 10):
        for x in range(-10, 10):
            if x * x + y * y > 100:
                continue
            ahead = x * tx + y * ty
            aside = x * ty - y * tx
            if chomp and ahead > 0 and aside * aside * 100 < ahead * ahead * 18:
                continue
            FB[(py + 10 + y) * SIZE + px + 10 + x] = BLUE
    digits(14, points, 0)
    digits(SIZE - 14, best, 1)
