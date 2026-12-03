export function dateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatDateLabel(d: Date): string {
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function last14Days(from: Date): Date[] {
  return Array.from({ length: 14 }, (_, i) => {
    const d = new Date(from);
    d.setDate(d.getDate() - (13 - i));
    return d;
  });
}

// Monday of the week containing `d`.
export function startOfWeek(d: Date): Date {
  const result = new Date(d);
  const day = result.getDay(); // 0 = Sunday .. 6 = Saturday
  const diff = day === 0 ? -6 : 1 - day;
  result.setDate(result.getDate() + diff);
  return result;
}

export function weekDates(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
}

// Moves a selected day (YYYY-MM-DD) by `days`, keeping its weekday when
// swiping weeks. Landing in the current week selects today.
export function shiftSelection(selected: string, days: number, today: string): string {
  const [y, m, d] = selected.split('-').map(Number);
  const next = new Date(y, m - 1, d + days);
  const [ty, tm, td] = today.split('-').map(Number);
  const thisWeek = dateKey(startOfWeek(new Date(ty, tm - 1, td)));
  return dateKey(startOfWeek(next)) === thisWeek || dateKey(next) > today ? today : dateKey(next);
}

// A horizontal swipe on History's day view: right goes back a day, left
// goes forward a day until today, and left on today hands over to the
// Today tab.
export function daySwipe(
  selected: string,
  direction: 'left' | 'right',
  today: string
): { date: string } | { todayTab: true } {
  if (direction === 'left' && selected >= today) return { todayTab: true };
  const [y, m, d] = selected.split('-').map(Number);
  return { date: dateKey(new Date(y, m - 1, d + (direction === 'right' ? -1 : 1))) };
}

// History shows past days only (today lives on the Today tab): its last
// selectable day is yesterday.
export function historyLastDay(now: Date): string {
  return dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Nov 23 – 29", or "Nov 30 – Dec 6" when the week crosses a month.
export function weekRangeLabel(weekStart: Date): string {
  const end = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 6);
  const from = `${MONTHS[weekStart.getMonth()]} ${weekStart.getDate()}`;
  const to = end.getMonth() === weekStart.getMonth() ? `${end.getDate()}` : `${MONTHS[end.getMonth()]} ${end.getDate()}`;
  return `${from} – ${to}`;
}

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

// Timestamp for a meal added to a past day (YYYY-MM-DD): local noon, so it
// lands on that calendar day in any timezone. The time itself isn't shown.
export function backdatedLoggedAt(key: string): string {
  const d = parseKey(key);
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

// "Logging for Sun, Nov 29" — shown in Log a meal when adding to a past day.
export function loggingForLabel(key: string): string {
  const d = parseKey(key);
  return `Logging for ${WEEKDAYS_SHORT[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// Moves a week start by `days`, never past the current week (History has
// nothing to show after it). Works from the latest state, so quick
// back-to-back swipes can't overshoot.
export function stepWeek(prev: Date, days: number, currentWeekStart: Date): Date {
  const next = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + days);
  return next > currentWeekStart ? new Date(currentWeekStart) : next;
}

// History's week strip: one page per week up to the current week (the
// last page), so swiping is a plain native scroll. `pages` comes from
// historyRange; WEEK_PAGES is the upper bound.
export const WEEK_PAGES = 105;

export function weekAtPage(page: number, currentWeekStart: Date, pages = WEEK_PAGES): Date {
  const c = currentWeekStart;
  return new Date(c.getFullYear(), c.getMonth(), c.getDate() - (pages - 1 - page) * 7);
}

export function pageOfWeek(weekStart: Date, currentWeekStart: Date, pages = WEEK_PAGES): number {
  // Rounded so a daylight-saving hour doesn't shift the week.
  const weeks = Math.round((currentWeekStart.getTime() - weekStart.getTime()) / (7 * 24 * 3600 * 1000));
  return pages - 1 - weeks;
}

// How far back History goes: to the Monday 4 weeks before the week of the
// user's first log (this week minus 4 when there are no logs yet).
const WEEKS_BEFORE_FIRST_LOG = 4;

export function historyRange(firstDay: string | null, currentWeekStart: Date): { pages: number; earliestDay: string } {
  const firstWeek = firstDay ? startOfWeek(parseKey(firstDay)) : currentWeekStart;
  const earliest = new Date(firstWeek.getFullYear(), firstWeek.getMonth(), firstWeek.getDate() - WEEKS_BEFORE_FIRST_LOG * 7);
  const weeks = Math.round((currentWeekStart.getTime() - earliest.getTime()) / (7 * 24 * 3600 * 1000));
  const pages = Math.min(WEEK_PAGES, Math.max(1, weeks + 1));
  return { pages, earliestDay: dateKey(weekAtPage(0, currentWeekStart, pages)) };
}
