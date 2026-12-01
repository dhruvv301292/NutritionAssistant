// Geometry of the tab bar's sliding pill. `progress` is the pager position
// (0 = first tab, 1.5 = halfway between the second and third). `x` is
// measured from the inner edge of the bar's padding.
export function tabPill(
  progress: number,
  barWidth: number,
  tabs: number,
  padding: number,
  gap: number
): { width: number; x: number } {
  const width = (barWidth - padding * 2 - gap * (tabs - 1)) / tabs;
  return { width, x: progress * (width + gap) };
}
