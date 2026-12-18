// The numerals, each drawn as one or two lines on a 60 by 100 grid and then given thickness.
// The flat-topped 3 and the open 4 are on purpose.
export const STROKE = 17;
const r = 8.5;  // half the stroke, so edges land on the grid
export const GLYPHS = {
  0: [60, ["M30 8.5C15 8.5 8.5 18 8.5 32V68C8.5 82 15 91.5 30 91.5S51.5 82 51.5 68V32C51.5 18 45 8.5 30 8.5Z"]],
  1: [40, ["M2 24L27.5 10V100"]],
  2: [58, ["M8.5 36V30C8.5 16 16 8.5 29 8.5S49.5 16 49.5 29C49.5 39 45 46 37 56L10 91.5H56"]],
  3: [58, ["M4 8.5H47L26 42C42 42 49.5 51 49.5 66C49.5 83 42 91.5 28 91.5C15 91.5 8.5 84 8.5 70"]],
  4: [62, ["M26 0L9 69H62", "M44 40V100"]],
  5: [58, ["M52 8.5H12V45C17 40 22 38 29 38C43 38 49.5 47 49.5 64C49.5 82 42 91.5 28 91.5C15 91.5 8.5 84 8.5 71"]],
  6: [60, ["M50 22C47 13 40 8.5 31 8.5C15 8.5 8.5 20 8.5 40V66C8.5 83 16 91.5 30 91.5S51.5 83 51.5 67S44 43 30 43C19 43 10 50 8.5 61"]],
  7: [54, ["M2 8.5H44L19 100"]],
  8: [60, ["M30 46C17 46 11 38 11 27.5S17 8.5 30 8.5S49 17 49 27.5S43 46 30 46C15 46 8.5 55 8.5 68.5S15 91.5 30 91.5S51.5 82 51.5 68.5S45 46 30 46Z"]],
  9: [60, ["M10 78C13 87 20 91.5 29 91.5C45 91.5 51.5 80 51.5 60V34C51.5 17 44 8.5 30 8.5S8.5 17 8.5 33S16 57 30 57C41 57 50 50 51.5 39"]],
  ",": [24, ["M14 79V91L8 103"]],
  ".": [24, [`M${12} ${100 - 2 * r}V100`]],
  "…": [86, ["M12 83V100", "M42 83V100", "M72 83V100"]],
  "—": [60, ["M4 52H56"]],
  K: [60, ["M8.5 0V100", "M54 0L14 52L56 100"]],
  M: [78, ["M8.5 100V0", "M10 8L39 60L68 8", "M69.5 0V100"]],
};
const GAP = 7;

// Digits can be drawn wider without getting thicker, like stretching a wire shape.
const widen = (d, k) => {
  let x = true;  // coordinates alternate x and y, except after V and H
  return d.replace(/([A-Z])|-?[\d.]+/g, (m, letter) => {
    if (letter) { x = letter !== "V"; return m; }
    const out = x ? +(m * k).toFixed(2) : m;
    x = !x;
    return " " + out;
  });
};

// Lay out a string. Returns its width and the lines to draw, in grid units.
export function layout(text, stretch = 1) {
  let x = 0;
  const lines = [];
  for (const ch of text.toUpperCase()) {
    const [width, paths] = GLYPHS[ch] ?? GLYPHS["—"], k = ",.…".includes(ch) ? 1 : stretch;
    // keep half a stroke clear at each side whatever the width
    for (const d of paths) lines.push({ d: widen(d, (width * k - STROKE) / (width - STROKE)), x: x + r - r * (width * k - STROKE) / (width - STROKE) });
    x += width * k + GAP;
  }
  return { width: x - GAP, lines };
}
