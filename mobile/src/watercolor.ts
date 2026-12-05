// Geometry for the fiber tile's watercolour wash: a few organic blobs of
// leaf greens, each filled with a radial gradient that fades out, so they
// overlap and bleed into each other like wet pigment.

const seeded = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

const f = (n: number) => n.toFixed(1);

// A soft, irregular closed shape around (cx, cy): eight points at jittered
// radii joined by quadratic curves through their midpoints.
export function blobPath(cx: number, cy: number, rx: number, ry: number, seed: number): string {
  const r = seeded(seed);
  const n = 8;
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = 0.72 + r() * 0.5;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  const mid = (a: [number, number], b: [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const m0 = mid(pts[n - 1], pts[0]);
  let d = `M${f(m0[0])} ${f(m0[1])}`;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const m = mid(p, pts[(i + 1) % n]);
    d += `Q${f(p[0])} ${f(p[1])} ${f(m[0])} ${f(m[1])}`;
  }
  return d + 'Z';
}

// Colour, centre and radii as fractions of the tile: pale lime pools at the
// top, deep leaf and teal pools along the bottom, two small accents so the
// colour reads as separate washes rather than one smooth gradient.
const SPOTS: [string, number, number, number, number][] = [
  ['#d8f794', 0.12, 0.08, 0.6, 0.55],
  ['#a5e86a', 0.92, 0.02, 0.5, 0.5],
  ['#0f8a3c', 0.92, 0.95, 0.62, 0.6],
  ['#139e86', 0.22, 1.05, 0.55, 0.5],
  ['#55c95c', 0.55, 0.5, 0.42, 0.38],
  ['#eafaa8', 0.62, 0.18, 0.28, 0.22],
  ['#0a7a3a', 0.6, 1.08, 0.35, 0.3],
];
const SEED = 7;

export type WashSpot = { color: string; d: string };

export function washSpots(width: number, height: number): WashSpot[] {
  if (width <= 0 || height <= 0) return [];
  return SPOTS.map(([color, x, y, rx, ry], i) => ({
    color,
    d: blobPath(x * width, y * height, rx * width, ry * height * 1.6, SEED * 31 + i * 7),
  }));
}
