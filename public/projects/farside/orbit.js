// The sums behind "throw it fast enough and it stops landing."
// Farside's Moon: radius 200 km, surface gravity 1.62 m/s². Pure maths, no DOM,
// so it can be tested on its own. Distances in metres, speeds in m/s.

export const MOON = { R: 200_000, g: 1.62 };
// Standard gravitational parameter GM = g·R² (so that g = GM/R² at the surface).
export const GM = MOON.g * MOON.R * MOON.R;

// Speed for a circular orbit skimming the surface: √(gR) ≈ 569 m/s.
export const circularSpeed = (R = MOON.R, g = MOON.g) => Math.sqrt(g * R);
// Speed to leave for good: √2 × circular ≈ 805 m/s.
export const escapeSpeed = (R = MOON.R, g = MOON.g) => Math.sqrt(2 * g * R);

// Fire horizontally from just above the surface at speed v. Because the launch is
// horizontal at r = R, that point is one apsis of the resulting ellipse; the other
// apsis is 2a − R. Below circular speed the far apsis is the launch and the near one
// dips under the surface (it lands); at or above circular speed the launch is the low
// point, so it clears the ground (it orbits); at or above escape speed it never returns.
export function apsides(v, R = MOON.R) {
  const energy = (v * v) / 2 - GM / R;          // specific orbital energy
  if (energy >= 0) return { periapsis: R, apoapsis: Infinity }; // parabola/hyperbola: escapes
  const a = -GM / (2 * energy);                  // semi-major axis
  const other = 2 * a - R;
  return { periapsis: Math.min(R, other), apoapsis: Math.max(R, other) };
}

// What happens to a horizontal surface launch at speed v.
export function fate(v, R = MOON.R, g = MOON.g) {
  const vc = circularSpeed(R, g), ve = escapeSpeed(R, g), slack = 1e-6;
  if (v < vc - slack) return "land";
  if (v < ve - slack) return "orbit";
  return "escape";
}

// Acceleration from the Moon's gravity at position (x, y) with the centre at (0, 0).
export function accel(x, y) {
  const r2 = x * x + y * y, r = Math.sqrt(r2), pull = -GM / r2;
  return [pull * x / r, pull * y / r];
}

// Walk the path for a horizontal launch at speed v, starting at the top of the Moon
// (0, R) moving in +x. Velocity-Verlet, which conserves the orbit cleanly. Stops when
// it hits the ground, flies far away, or runs out of steps. Returns the points (in
// metres, centre at origin), the closest and furthest it got, and the outcome.
// h is the launch height above the surface. At h = 0 it's the "just above the ground"
// case the sums describe; the toy launches from a low hill (Newton's cannonball) so the
// arc visibly lengthens with speed before it wraps into orbit.
export function trajectory(v, { dt = 2, maxSteps = 200_000, far = 20, h = 0 } = {}) {
  const y0 = MOON.R + h;
  let x = 0, y = y0, vx = v, vy = 0;
  let [ax, ay] = accel(x, y);
  const pts = [[x, y]];
  let min = MOON.R, max = MOON.R, outcome = "orbit";
  const bound = MOON.R * far, every = Math.max(1, Math.floor(maxSteps / 4000));
  for (let i = 1; i <= maxSteps; i++) {
    x += vx * dt + 0.5 * ax * dt * dt;
    y += vy * dt + 0.5 * ay * dt * dt;
    const [nx, ny] = accel(x, y);
    vx += 0.5 * (ax + nx) * dt; vy += 0.5 * (ay + ny) * dt;
    ax = nx; ay = ny;
    const r = Math.hypot(x, y);
    min = Math.min(min, r); max = Math.max(max, r);
    if (i % every === 0) pts.push([x, y]);
    if (r <= MOON.R) { outcome = "land"; pts.push([x, y]); break; }
    if (r >= bound) { outcome = "escape"; pts.push([x, y]); break; }
    // One full loop back up past the start: it's in a stable orbit.
    if (i > 2 && y >= y0 - 1 && vy >= 0 && x >= 0 && pts.length > 10) {
      const back = Math.hypot(x, y - y0);
      if (back < MOON.R * 0.02) { outcome = "orbit"; break; }
    }
  }
  return { pts, min, max, outcome };
}
