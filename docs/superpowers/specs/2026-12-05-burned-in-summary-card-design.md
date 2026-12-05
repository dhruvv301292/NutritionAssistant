# Calories burned inside History's summary card

## Why
History shows "2,340 kcal burned" as a loose grey line above the day card,
while everything else about calories lives in the card's calories bar. The
burned number should sit with the calories bar, not apart from it.

## What
- Remove the separate burned line above the day card in `HistoryScreen`.
- In `SummaryBars` (History's compact card with the calories + macro bars),
  show burned centred directly above the calories bar: a running-person icon
  (`MaterialCommunityIcons` `run`, already a dependency) followed by
  "2,340 kcal burned" (existing `dayBurnedText`).
- Same muted text styling as the old line, sized to fit the card.
- Days with no Health data (or no Health module): nothing is shown, no gap.
- The calories bar itself is unchanged: still eaten vs calorie goal.

## Non-goals
- No change to what the bar measures, the Today screen, or the weekly
  burned-vs-eaten card.
- Days with nothing logged show the "Nothing logged" box, not the card, so
  burned is not shown there (it was shown before). Accepted: the card is
  where burned lives now.

## Approaches considered
- **A (chosen, adjusted by user):** burned text in the calories row, placed
  centred above the bar with a running icon.
- B: burned marker on the bar - rejected, burned usually exceeds the goal so
  the bar scale would change, and the 26 pt bar is already crowded.
- C: burned in the bar's amount text - rejected, too tight on narrow phones.

## Builder's calls
- `SummaryBars` gets an optional `burned?: number` prop; `Dashboard` passes
  it through from `HistoryScreen`'s `burnedByDate[selectedDate]`.
- Accessibility: the burned line is read as "2,340 kcal burned".
