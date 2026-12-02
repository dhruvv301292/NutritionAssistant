// Which side of a History bar's thumb its amount goes: to the right in the
// empty track when it fits there, otherwise to the left inside the fill.
// `fillWidth` includes the thumb (which sits at the end of the fill).
export function numberSide(barWidth: number, fillWidth: number, numberWidth: number, gap: number): 'left' | 'right' {
  return barWidth - fillWidth >= numberWidth + gap * 2 ? 'right' : 'left';
}

const PAD = 12;

// Where a History bar's name and amount go, given the bar, fill and thumb
// widths and the measured text widths. `fillWidth` includes the thumb.
// - The name sits at the left, on the fill — unless the thumb would cover
//   it (short fill): then it moves just after the thumb, on the track, and
//   the amount goes to the far end.
// - Otherwise the amount goes after the thumb when it fits, else before the
//   thumb inside the fill.
// An empty bar is fillWidth 0 (no thumb).
export function barText(
  barWidth: number,
  fillWidth: number,
  thumbWidth: number,
  labelWidth: number,
  amountWidth: number,
  gap: number
): { labelLeft: number; labelOnFill: boolean; amountLeft: number; amountOnFill: boolean } {
  const farEnd = barWidth - PAD - amountWidth;
  if (fillWidth <= 0) return { labelLeft: PAD, labelOnFill: false, amountLeft: farEnd, amountOnFill: false };
  if (fillWidth - thumbWidth < PAD + labelWidth + gap) {
    return { labelLeft: fillWidth + gap, labelOnFill: false, amountLeft: farEnd, amountOnFill: false };
  }
  if (barWidth - fillWidth >= amountWidth + gap * 2) {
    return { labelLeft: PAD, labelOnFill: true, amountLeft: fillWidth + gap, amountOnFill: false };
  }
  return { labelLeft: PAD, labelOnFill: true, amountLeft: fillWidth - thumbWidth - gap - amountWidth, amountOnFill: true };
}
