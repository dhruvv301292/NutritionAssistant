# Week summary on long-press (History)

Date: 2026-12-01
Status: draft, awaiting approval

## Why

The user wants a quick read on how a week is going against the calorie
goal without adding up days by hand.

## What

Long-pressing the History week strip shows a summary of the week shown:
calories eaten, the goal for those days, and whether the user is on track.

### Which days count (decided)

- **Past weeks:** if 3 or more of the 7 days have no meals logged, no
  summary; a transient message: **"Not enough data to summarise this week"**.
- **Current week:** always summarised, Monday through **yesterday**; today
  never counts.
- Unlogged days (1–2 in a past week, any in the current week) are left out
  of both totals; the header says "N of M days". (Agreed.)
- Current week on a Monday (no finished days): message "No full days yet
  this week". (Agreed.)

### Summary (agreed)

```
Week of Nov 24 · 5 of 7 days
Eaten   9,840 kcal
Goal   10,250 kcal (5 × 2,050)
✓ On track — 4% under goal
```

- Goal = current calorie goal × counted days (past goals aren't stored, so
  past weeks use today's goal).
- On track = within 5% of the goal total either way; otherwise "Over by
  N%" / "Under by N%".
- Future weeks can't be shown (the strip doesn't go past the current week).

## Approach (picked)

1. **App fetches each needed day** with the existing daily summary call
   (in parallel, reusing History's per-day cache) and computes the week in
   a pure function. No backend change; ships OTA. (Picked.)
2. New backend week endpoint — faster, but backend + app work and a deploy.

## Design notes

- Pure `weekSummary(days, goal, today)` in `mobile/src/weekSummary.ts`
  (unit tested): input per-day `{ date, calories, mealCount }` for the
  week's dates; returns `{ kind: 'summary', counted, total, eaten, goal,
  status: 'on-track' | 'over' | 'under', percent }` or `{ kind: 'message',
  text }`.
- Long-press (≈400 ms) on the week strip; while loading, a small spinner;
  result in a compact popover card under the strip that dismisses on tap
  anywhere or after ~4 s for the message variant (transient).
- Days after today in the current week are never fetched.

## Non-goals

- Macros other than calories; storing goal history; week-to-week trends.

## Left to the builder

- Card styling within the theme; exact long-press duration.
