# gokulan.uk

My portfolio. Each project on it is a working tool you can use, not a screenshot. It runs on
Cloudflare Workers with a D1 database.

**Live:** [gokulan.uk](https://gokulan.uk)

## What's in it

| Page | What it does | Worth a look |
|---|---|---|
| [Formula 1, 1950 to 2026](https://gokulan.uk/projects/f1/) | Every championship race, with 91 of the 93 races since 2023 replayed in 3D from car position data | [`public/projects/f1/`](public/projects/f1/), data built by [F1-dashboard](https://github.com/GokulanRatna/F1-dashboard) |
| [Overhead](https://gokulan.uk/projects/overhead/) | Every launch since 1942 on a globe you can rewind, with orbits, trip planning and star trips computed by a Rust/WebAssembly engine; refreshed daily | [`public/projects/overhead/`](public/projects/overhead/), source and data pipeline in [overhead](https://github.com/GokulanRatna/overhead) |
| [Network intrusion detector](https://gokulan.uk/projects/intrusion/) | A small neural network from my dissertation, running in the browser on 175,341 test flows | [`public/projects/intrusion/`](public/projects/intrusion/) |
| [Perth house prices](https://gokulan.uk/projects/perth/) | Nearest-neighbour price estimates from 12,227 sales, packed into a 192 KB binary file | [`public/projects/perth/`](public/projects/perth/) |
| [Snake](https://gokulan.uk/#play) | The game is written in C and compiled to WebAssembly. The server replays each game from its seed and moves to check the score before it reaches the leaderboard | [`snake/`](snake/), [`src/replay.js`](src/replay.js) |
| [Ohm Training sandbox](https://gokulan.uk/projects/ohm/) | A try-it-yourself copy of my strength-training journal, running in your browser against a simulated server | [`public/projects/ohm/`](public/projects/ohm/) |
| [Model Router](https://gokulan.uk/projects/router/) | A simulator of my router, which picks an AI model for each job and keeps spending under a £5 cap | [`public/projects/router/`](public/projects/router/) |
| [Accountancy dashboard](https://gokulan.uk/projects/dashboard/) | A practice dashboard on invented clients | [`public/projects/dashboard/`](public/projects/dashboard/) |

The home page draws each project's headline number with exactly that many dots.

## How it's built

- `src/worker.js` serves the static site, the metrics API and the score checks, with a strict
  Content-Security-Policy (scripts from this site only).
- `public/` is plain HTML, CSS and JavaScript modules. No framework and no build step, except Snake
  (`snake/build.sh`, Zig's C compiler) and a trimmed Three.js bundle in `public/vendor/`.
- `schema.sql` is the D1 database.

## Run the tests

```bash
node --test test/*.test.mjs public/projects/*/test.mjs
```

Needs Node 22 or later. Deploying needs a Cloudflare account and `wrangler deploy`.
