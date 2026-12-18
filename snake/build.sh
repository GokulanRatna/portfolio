#!/bin/sh
# Compile the game for the browser and the server's replay check. Needs Zig 0.17 for its C compiler.
set -eu
cd "$(dirname "$0")"
"${ZIG:-$HOME/Developer/tools/zig-0.17.1/zig}" cc -target wasm32-freestanding -std=c11 -O2 -Wall -Wextra -Werror \
  -mbulk-memory -fno-sanitize=all -nostdlib -s -Wl,--no-entry \
  -Wl,--export=snake_reset,--export=snake_steer,--export=snake_tick,--export=snake_score,--export=snake_draw \
  snake.c -o ../public/snake.wasm
wc -c ../public/snake.wasm
