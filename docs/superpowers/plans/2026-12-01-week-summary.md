# Week Summary — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Long-press on the History week strip shows the week's calories eaten vs goal and an on-track verdict.

**Architecture:** App-only. A pure `weekSummary` decides counted days, totals and verdict; HistoryScreen fetches the needed days (reusing its day cache) and shows the result in a card under the strip.

**Tech Stack:** Expo SDK 57, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-01-week-summary-design.md`

## Global Constraints

- Past week with ≥3 days without meals → message exactly "Not enough data to summarise this week" (transient, ~4 s).
- Current week: Monday through yesterday; today never counts; Monday → "No full days yet this week".
- Unlogged days excluded from eaten and goal; header "Week of {Mon d} · N of M days".
- Goal = current calorie_goal × counted days. On track = |eaten − goal| ≤ 5% of goal; else "Over by N%" / "Under by N%".
- Days after today never fetched.

## Review Focus

1. Past week with exactly 3 empty days → message (boundary) (Task 1 test).
2. Current week where every finished day is unlogged → message, not a 0/0 summary (Task 1 test).
3. Goal 0 → no divide-by-zero (Task 1 test).
4. Long-press while a summary request is in flight / week swiped mid-load → result for the wrong week must not show (Task 2: key result by week start).
5. Long-press must not trigger the week pager swipe or a date tap (Task 2 manual).

---

### Task 1: `weekSummary`

**Files:** Create `mobile/src/weekSummary.ts`, `mobile/src/__tests__/weekSummary.test.ts`

**Produces:**
```ts
type DayIntake = { date: string; calories: number; mealCount: number };
type WeekResult =
  | { kind: 'message'; text: string }
  | { kind: 'summary'; counted: number; total: number; eaten: number; goal: number;
      status: 'on-track' | 'over' | 'under'; percent: number };
function weekDaysToCount(weekDates: string[], today: string): string[]  // dates < today
function weekSummary(days: DayIntake[], dailyGoal: number, isCurrentWeek: boolean): WeekResult
```
- `days` = intake for `weekDaysToCount` dates. `total` = days.length; `counted` = days with mealCount > 0.

- [ ] **Step 1: Failing tests:**
  - past week, 7 days, 5 logged at 2000 each, goal 2050 → summary counted 5, total 7, eaten 10000, goal 10250, status on-track, percent 2 (rounded |10000−10250|/10250).
  - past week with 3 unlogged → `{kind:'message', text:'Not enough data to summarise this week'}`; with 2 unlogged → summary.
  - current week, days [] (Monday) → message "No full days yet this week".
  - current week, 2 days both unlogged → message "Nothing logged yet this week" (plan call: spec silent; a 0-day summary is meaningless).
  - over: eaten 12000 vs goal 10000 → status over, percent 20; under: 8000 vs 10000 → under, 20.
  - goal 0 → status on-track when eaten 0, otherwise over with percent 0 (no NaN).
  - `weekDaysToCount(['2026-11-30',...,'2026-12-06'], '2026-12-02')` → ['2026-11-30','2026-12-01'].
- [ ] **Steps 2–4:** RED → implement → GREEN (`npm test`).
- [ ] **Step 5: Commit** `feat(mobile): weekSummary decides counted days, totals and verdict`.

### Task 2: Long-press card on History

**Files:** Modify `mobile/src/screens/HistoryScreen.tsx`; create `mobile/src/components/WeekSummaryCard.tsx`

- `onLongPress` (delayLongPress 400) on a Pressable wrapping the week strip; date chips keep their own taps.
- Fetch intake for `weekDaysToCount(week, today)` via `cacheRef` or `dailySummary` (parallel), `mealCount = summary.meals.length`, `calories = summary.total.calories`.
- State `{ weekKey, result } | 'loading' | null`; ignore results whose weekKey ≠ current week start.
- Card under the strip (inside the header overlay): summary layout per spec, ✓/↑/↓ verdict line coloured accent2 / danger / textMuted; tap anywhere (backdrop Pressable) dismisses; message variant auto-dismisses after 4 s.
- [ ] Build, `npx tsc --noEmit`, `npm test`, check on simulator (long-press via user), commit `feat(mobile): long-press the History week strip for a week summary`.
