import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekDaysToCount, weekSummary, type DayIntake } from '../weekSummary.ts';

const day = (d: number, calories: number, mealCount = calories > 0 ? 2 : 0): DayIntake =>
  ({ date: `2026-11-${String(d).padStart(2, '0')}`, calories, mealCount });

test('past week with 5 logged days is summarised over those days', () => {
  const days = [day(23, 2000), day(24, 2000), day(25, 2000), day(26, 2000), day(27, 2000), day(28, 0), day(29, 0)];
  assert.deepEqual(weekSummary(days, 2050, false), {
    kind: 'summary', counted: 5, total: 7, eaten: 10000, goal: 10250, status: 'on-track', percent: 2,
  });
});

test('past week with 3 or more unlogged days has not enough data', () => {
  const three = [day(23, 2000), day(24, 2000), day(25, 2000), day(26, 2000), day(27, 0), day(28, 0), day(29, 0)];
  assert.deepEqual(weekSummary(three, 2050, false), { kind: 'message', text: 'Not enough data to summarise this week' });
  const two = [day(23, 2000), day(24, 2000), day(25, 2000), day(26, 2000), day(27, 2000), day(28, 0), day(29, 0)];
  assert.equal(weekSummary(two, 2050, false).kind, 'summary');
});

test('current week on a Monday has no full days yet', () => {
  assert.deepEqual(weekSummary([], 2050, true), { kind: 'message', text: 'No full days yet this week' });
});

test('current week with only unlogged finished days says nothing logged yet', () => {
  assert.deepEqual(weekSummary([day(30, 0), day(1, 0)], 2050, true), { kind: 'message', text: 'Nothing logged yet this week' });
});

test('current week is summarised even with few days', () => {
  const r = weekSummary([day(30, 1800)], 2000, true);
  assert.deepEqual(r, { kind: 'summary', counted: 1, total: 1, eaten: 1800, goal: 2000, status: 'under', percent: 10 });
});

test('over and under by more than 5%', () => {
  const over = weekSummary([day(23, 6000), day(24, 6000)], 5000, false);
  assert.equal(over.kind === 'summary' && over.status, 'over');
  assert.equal(over.kind === 'summary' && over.percent, 20);
  const under = weekSummary([day(23, 4000), day(24, 4000)], 5000, false);
  assert.equal(under.kind === 'summary' && under.status, 'under');
  assert.equal(under.kind === 'summary' && under.percent, 20);
});

test('a goal of 0 never produces NaN', () => {
  const r = weekSummary([day(23, 1000)], 0, false);
  assert.equal(r.kind === 'summary' && Number.isNaN(r.percent), false);
});

test('only days before today count', () => {
  const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
  assert.deepEqual(weekDaysToCount(week, '2026-12-02'), ['2026-11-30', '2026-12-01']);
});
