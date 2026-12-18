#ifndef SNAKE_H
#define SNAKE_H
enum { SIZE = 500 };
enum { BLACK, WHITE, GREEN, RED, CYAN, BLUE };

void snake_reset(unsigned seed);
int snake_steer(int direction);  // 0 up, 1 right, 2 down, 3 left
int snake_tick(void);
int snake_score(void);
const unsigned char *snake_draw(int best);  // SIZE x SIZE palette numbers
#endif
