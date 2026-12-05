// Week summary for History's long-press: which days count, calories eaten
// against the goal for those days, and whether that's on track. Days with
// nothing logged are left out of both totals (unlogged isn't the same as
// eating nothing).

export type DayIntake = { date: string; calories: number; mealCount: number };

export type WeekResult =
  | { kind: 'message'; text: string }
  | {
      kind: 'summary';
      counted: number;
      total: number;
      eaten: number;
      goal: number;
      status: 'on-track' | 'over' | 'under';
      percent: number;
    };

// Past weeks need at least this many logged days out of 7.
const MAX_UNLOGGED_PAST = 2;
// Within this share of the goal either way counts as on track.
const ON_TRACK_PERCENT = 5;

// The week's dates that can count: those before today (today is still in
// progress, later days haven't happened).
export function weekDaysToCount(weekDates: string[], today: string): string[] {
  return weekDates.filter((d) => d < today);
}

export function weekSummary(days: DayIntake[], dailyGoal: number, isCurrentWeek: boolean): WeekResult {
  const logged = days.filter((d) => d.mealCount > 0);
  if (isCurrentWeek) {
    if (days.length === 0) return { kind: 'message', text: 'No full days yet this week' };
    if (logged.length === 0) return { kind: 'message', text: 'Nothing logged yet this week' };
  } else if (days.length - logged.length > MAX_UNLOGGED_PAST) {
    return { kind: 'message', text: 'Not enough data to summarise this week' };
  }

  const eaten = Math.round(logged.reduce((sum, d) => sum + d.calories, 0));
  const goal = Math.round(dailyGoal * logged.length);
  const percent = goal > 0 ? Math.round((Math.abs(eaten - goal) / goal) * 100) : 0;
  const status =
    goal > 0 ? (percent <= ON_TRACK_PERCENT ? 'on-track' : eaten > goal ? 'over' : 'under') : eaten > 0 ? 'over' : 'on-track';
  return { kind: 'summary', counted: logged.length, total: days.length, eaten, goal, status, percent };
}

export type EnergyBalance = {
  burned: number;
  consumed: number;
  // Logged days that also have Health data, out of the logged (counted) days.
  days: number;
  counted: number;
  kind: 'deficit' | 'surplus' | 'balanced';
  difference: number;
  perDay: number;
};

// Within this many kcal either way counts as balanced.
const BALANCED_KCAL = 50;

// Burned vs consumed over the week's logged days that also have Health
// data (active + resting kcal per date). Null when there's no Health data.
export function energyBalance(days: DayIntake[], burnedByDate: Record<string, number>): EnergyBalance | null {
  const logged = days.filter((d) => d.mealCount > 0);
  const both = logged.filter((d) => (burnedByDate[d.date] ?? 0) > 0);
  if (both.length === 0) return null;
  const burned = Math.round(both.reduce((s, d) => s + burnedByDate[d.date], 0));
  const consumed = Math.round(both.reduce((s, d) => s + d.calories, 0));
  const diff = burned - consumed;
  const kind = Math.abs(diff) <= BALANCED_KCAL ? 'balanced' : diff > 0 ? 'deficit' : 'surplus';
  return {
    burned,
    consumed,
    days: both.length,
    counted: logged.length,
    kind,
    difference: Math.abs(diff),
    perDay: Math.round(Math.abs(diff) / both.length),
  };
}

// "2,340 kcal burned" for one day in History (active + resting, from
// Health); null when Health has nothing for that day.
export function dayBurnedText(kcal: number | undefined): string | null {
  return kcal && kcal > 0 ? `${Math.round(kcal).toLocaleString('en-US')} kcal burned` : null;
}

export type DayBalance = { burned: number; kind: 'deficit' | 'surplus' | 'balanced'; difference: number };

// One day's calories eaten vs burned (active + resting, from Health), for
// the calories breakdown in History. Null when Health has nothing that day.
export function dayBalance(eaten: number, burned: number | undefined): DayBalance | null {
  if (!burned || burned <= 0) return null;
  const b = Math.round(burned);
  const diff = b - Math.round(eaten);
  const kind = Math.abs(diff) <= BALANCED_KCAL ? 'balanced' : diff > 0 ? 'deficit' : 'surplus';
  return { burned: b, kind, difference: Math.abs(diff) };
}
