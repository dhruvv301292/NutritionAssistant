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

// Colour, centre and radii as fractions of the tile: light spring greens
// top-left and top-right, deep leaf greens along the bottom. The ends are
// pushed apart (paler top, darker bottom) so the shift is clearly visible.
const SPOTS: [string, number, number, number, number][] = [
  ['#c6f584', 0.15, 0.05, 0.75, 0.7],
  ['#a8ea70', 0.95, 0.0, 0.55, 0.55],
  ['#13883e', 0.9, 0.95, 0.8, 0.75],
  ['#1d9f6c', 0.25, 1.05, 0.6, 0.55],
  ['#5fd36a', 0.55, 0.5, 0.5, 0.45],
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
