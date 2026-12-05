// Geometry for the sodium tile's texture: a faint isometric grid of cubes
// (salt grows as cubic crystals). Cubes fade in along the tile's diagonal,
// from nothing under the label at the top-left to full strength at the
// bottom-right. Cubes are grouped into a few strength bands so the tile
// draws a handful of paths instead of hundreds of polygons.

export const LATTICE_BANDS = 5;

// Diagonal positions (0 = top-left, 1 = bottom-right) where the fade starts
// and where it reaches full strength.
const FADE_START = 0.22;
const FADE_END = 0.7;

export type LatticeBand = {
  level: number; // 1..LATTICE_BANDS, strength of this band
  top: string; // SVG path of the cubes' top faces
  left: string; // SVG path of the cubes' left faces
};

const f = (n: number) => n.toFixed(1);

export function latticeBands(width: number, height: number, size: number): LatticeBand[] {
  if (width <= 0 || height <= 0) return [];
  const dx = size * Math.sqrt(3);
  const h = dx / 2;
  const tops: string[] = Array(LATTICE_BANDS + 1).fill('');
  const lefts: string[] = Array(LATTICE_BANDS + 1).fill('');
  for (let row = 0; row * 1.5 * size < height + 2 * size; row++) {
    for (let col = -1; col * dx < width + dx; col++) {
      const cx = col * dx + (row % 2 ? h : 0);
      const cy = row * 1.5 * size;
      const t = (Math.min(Math.max(cx / width, 0), 1) + Math.min(cy / height, 1)) / 2;
      const weight = Math.min(Math.max((t - FADE_START) / (FADE_END - FADE_START), 0), 1);
      const level = Math.ceil(weight * LATTICE_BANDS);
      if (level === 0) continue;
      tops[level] += `M${f(cx)} ${f(cy - size)}L${f(cx + h)} ${f(cy - size / 2)}L${f(cx)} ${f(cy)}L${f(cx - h)} ${f(cy - size / 2)}Z`;
      lefts[level] += `M${f(cx - h)} ${f(cy - size / 2)}L${f(cx)} ${f(cy)}L${f(cx)} ${f(cy + size)}L${f(cx - h)} ${f(cy + size / 2)}Z`;
    }
  }
  const bands: LatticeBand[] = [];
  for (let level = 1; level <= LATTICE_BANDS; level++) {
    if (tops[level]) bands.push({ level, top: tops[level], left: lefts[level] });
  }
  return bands;
}
