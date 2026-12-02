// Which side of a History bar's thumb its amount goes: to the right in the
// empty track when it fits there, otherwise to the left inside the fill.
// `fillWidth` includes the thumb (which sits at the end of the fill).
export function numberSide(barWidth: number, fillWidth: number, numberWidth: number, gap: number): 'left' | 'right' {
  return barWidth - fillWidth >= numberWidth + gap * 2 ? 'right' : 'left';
}
