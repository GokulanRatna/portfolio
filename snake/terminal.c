// The same game in a terminal. Arrows or WASD, q to quit.
#include "snake.h"
#include <poll.h>
#include <stdio.h>
#include <stdlib.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

static struct termios saved;
static void restore(void) { tcsetattr(0, TCSANOW, &saved); printf("\033[0m\033[?25h\n"); }

int main(void) {
  if (tcgetattr(0, &saved)) return fputs("Run me in a terminal at least 100 wide and 51 tall.\n", stderr), 1;
  atexit(restore);
  struct termios raw = saved;
  raw.c_lflag &= ~(tcflag_t)(ICANON | ECHO);
  tcsetattr(0, TCSANOW, &raw);
  printf("\033[2J\033[?25l");
  static const int ansi[] = {16, 231, 34, 196, 51, 21};
  snake_reset((unsigned)time(0));
  do {
    const unsigned char *p = snake_draw(0);
    printf("\033[H");
    for (int y = 2; y < SIZE; y += 10) {  // each character shows two 5px squares
      for (int x = 2; x < SIZE; x += 5)
        printf("\033[38;5;%d;48;5;%dm▀", ansi[p[y * SIZE + x]], ansi[p[(y + 5) * SIZE + x]]);
      printf("\033[0m\n");
    }
    fflush(stdout);
    usleep(100000);
    for (struct pollfd in = {0, POLLIN, 0}; poll(&in, 1, 0) > 0;) {
      char c;
      if (read(0, &c, 1) != 1 || c == 'q') return 0;
      switch (c) {  // arrows arrive as ESC [ A..D
        case 'w': case 'A': snake_steer(0); break;
        case 'd': case 'C': snake_steer(1); break;
        case 's': case 'B': snake_steer(2); break;
        case 'a': case 'D': snake_steer(3); break;
      }
    }
  } while (snake_tick());
  printf("Game over. You scored %d.", snake_score());
}
