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
