// Geometry for ProgressRing, kept free of React for `npm test`.

// The second lap never closes fully, so its shadowed end stays visible
// instead of meeting its own start.
export const MAX_OVERFLOW = 97;

// Splits a percentage into the first lap (0..100) and, past the goal, how
// far the second lap goes (null under the goal).
export function ringLaps(pct: number): { base: number; overflow: number | null } {
  if (!(pct > 0)) return { base: 0, overflow: null };
  if (pct <= 100) return { base: pct, overflow: null };
  return { base: 100, overflow: Math.min(pct - 100, MAX_OVERFLOW) };
}

// Point at `pct` percent around a ring centred on (c, c), starting at
// 12 o'clock and going clockwise.
export function pointOnRing(c: number, radius: number, pct: number): { x: number; y: number } {
  const angle = (pct / 100) * 2 * Math.PI - Math.PI / 2;
  return { x: c + radius * Math.cos(angle), y: c + radius * Math.sin(angle) };
}

// Darker shade of a #rrggbb colour (factor 0..1 of each channel). Used for
// the second lap so it reads apart from the full first lap. Other colour
// formats come back unchanged.
export function darken(hex: string, factor: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (shift: number) => Math.round(((n >> shift) & 0xff) * factor).toString(16).padStart(2, '0');
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

// SVG can't stroke a gradient around a circle, so the second lap is drawn
// as `steps` short arcs (percent of the ring, from..to) whose shade goes
// from 1 (the ring colour) down to `darkest`. Each arc runs a little into
// the next so no hairline seams show between them.
export function gradientSegments(
  overflow: number,
  steps: number,
  darkest: number
): { from: number; to: number; shade: number }[] {
  const size = overflow / steps;
  const overlap = Math.min(0.4, size / 2);
  return Array.from({ length: steps }, (_, i) => ({
    from: i * size,
    to: i === steps - 1 ? overflow : (i + 1) * size + overlap,
    shade: steps === 1 ? darkest : 1 - ((1 - darkest) * i) / (steps - 1),
  }));
}
