// Calorie goal imported from Fitness: today's Move goal plus the average
// daily resting (basal) calories over recent complete days. Days with no
// resting data (e.g. no Watch worn) are skipped, not averaged as 0.
// Returns null when there's nothing sensible to import.
export function fitnessCalorieGoal(
  moveGoal: number | null,
  restingDailyTotals: number[]
): { total: number; restingAvg: number; moveGoal: number } | null {
  if (!moveGoal || moveGoal <= 0) return null;
  const days = restingDailyTotals.filter((v) => v > 0);
  if (days.length === 0) return null;
  const restingAvg = Math.round(days.reduce((a, b) => a + b, 0) / days.length);
  return { moveGoal, restingAvg, total: Math.round((moveGoal + restingAvg) / 10) * 10 };
}

// Daily resting totals from HealthKit's per-day buckets, keeping only the
// complete days in [windowStart, startOfToday). Samples that cross midnight
// can add small slivers just before the window or for today; counting
// those as days would drag the average far down.
export function restingDaysInWindow(
  buckets: { startDate?: Date; kcal: number }[],
  windowStart: Date,
  startOfToday: Date
): number[] {
  return buckets
    .filter((b) => b.startDate && b.startDate >= windowStart && b.startDate < startOfToday)
    .map((b) => b.kcal);
}
