import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backdatedLoggedAt, dateKey, daySwipe, historyLastDay, historyRange, loggingForLabel, pageOfWeek, shiftSelection, stepWeek, WEEK_PAGES, weekAtPage, weekRangeLabel } from '../dateUtils.ts';

test('swiping a week keeps the same weekday selected', () => {
  assert.equal(shiftSelection('2026-11-26', -7, '2026-11-30'), '2026-11-19');
  assert.equal(shiftSelection('2026-11-19', 7, '2026-11-30'), '2026-11-26');
});

test('crosses month boundaries', () => {
  assert.equal(shiftSelection('2026-12-03', -7, '2026-12-10'), '2026-11-26');
});

test('a future day in the current week falls back to today', () => {
  assert.equal(shiftSelection('2026-11-29', 7, '2026-12-01'), '2026-12-01');
});

test('arriving at the current week selects today, even for an earlier weekday', () => {
  // Today is Thursday Dec 3; Monday Nov 23 + 7 lands on Monday Nov 30, in this week.
  assert.equal(shiftSelection('2026-11-23', 7, '2026-12-03'), '2026-12-03');
});

test('swiping right on History goes to the previous day', () => {
  assert.deepEqual(daySwipe('2026-11-30', 'right', '2026-11-30'), { date: '2026-11-29' });
  assert.deepEqual(daySwipe('2026-12-01', 'right', '2026-12-05'), { date: '2026-11-30' });
});

test('swiping left goes to the next day until today, then to the Today tab', () => {
  assert.deepEqual(daySwipe('2026-11-28', 'left', '2026-11-30'), { date: '2026-11-29' });
  assert.deepEqual(daySwipe('2026-11-30', 'left', '2026-11-30'), { todayTab: true });
});

test('History ends at yesterday', () => {
  assert.equal(historyLastDay(new Date(2026, 11, 1, 9)), '2026-11-30');
  assert.equal(historyLastDay(new Date(2027, 0, 1, 0, 5)), '2026-12-31');
});

test('week range label', () => {
  assert.equal(weekRangeLabel(new Date(2026, 10, 23)), 'Nov 23 – 29');
  assert.equal(weekRangeLabel(new Date(2026, 10, 30)), 'Nov 30 – Dec 6');
  assert.equal(weekRangeLabel(new Date(2026, 11, 28)), 'Dec 28 – Jan 3');
});

test('a back-dated meal is stamped at local noon of its day', () => {
  const d = new Date(backdatedLoggedAt('2026-11-29'));
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 10);
  assert.equal(d.getDate(), 29);
  assert.equal(d.getHours(), 12);
  assert.equal(d.getMinutes(), 0);
});

test('logging-for label', () => {
  assert.equal(loggingForLabel('2026-11-29'), 'Logging for Sun, Nov 29');
});

test('stepping weeks never goes past the current week', () => {
  const current = new Date(2026, 10, 30);
  assert.equal(dateKey(stepWeek(new Date(2026, 10, 23), 7, current)), '2026-11-30');
  assert.equal(dateKey(stepWeek(new Date(2026, 10, 30), 7, current)), '2026-11-30');
  assert.equal(dateKey(stepWeek(new Date(2026, 10, 30), -7, current)), '2026-11-23');
});

test('week pages: last page is the current week, earlier pages step back 7 days', () => {
  const current = new Date(2026, 10, 30);
  assert.equal(dateKey(weekAtPage(WEEK_PAGES - 1, current)), '2026-11-30');
  assert.equal(dateKey(weekAtPage(WEEK_PAGES - 2, current)), '2026-11-23');
  assert.equal(pageOfWeek(new Date(2026, 10, 23), current), WEEK_PAGES - 2);
  assert.equal(pageOfWeek(new Date(2026, 10, 30), current), WEEK_PAGES - 1);
});

test('week pages survive a daylight-saving change', () => {
  const current = new Date(2026, 10, 2); // week after DST ends (Nov 1)
  assert.equal(pageOfWeek(new Date(2026, 9, 26), current), WEEK_PAGES - 2);
});

test('history goes back to the week 4 weeks before the first log', () => {
  const current = new Date(2026, 11, 7); // Mon Dec 7
  // First log Wed Nov 25 → its week starts Nov 23 → 4 weeks earlier: Oct 26.
  const r = historyRange('2026-11-25', current);
  assert.equal(r.earliestDay, '2026-10-26');
  assert.equal(r.pages, 7); // Oct 26, Nov 2, 9, 16, 23, 30, Dec 7
  assert.equal(dateKey(weekAtPage(0, current, r.pages)), '2026-10-26');
  assert.equal(pageOfWeek(current, current, r.pages), r.pages - 1);
});

test('with no logs history covers this week and the 4 before', () => {
  const r = historyRange(null, new Date(2026, 11, 7));
  assert.equal(r.pages, 5);
  assert.equal(r.earliestDay, '2026-11-09');
});
