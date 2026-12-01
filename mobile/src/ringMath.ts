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
