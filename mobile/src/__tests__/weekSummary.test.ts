import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayBalance, dayBurnedText, energyBalance, weekDaysToCount, weekSummary, type DayIntake } from '../weekSummary.ts';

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

const intake = (d: number, calories: number, mealCount = 2) => ({ date: `2026-11-${d}`, calories, mealCount });

test('deficit when more was burned than eaten, with a per-day average', () => {
  const days = [intake(23, 1968), intake(24, 1968), intake(25, 1968), intake(26, 1968), intake(27, 1968), intake(28, 0, 0)];
  const burned = { '2026-11-23': 2522, '2026-11-24': 2522, '2026-11-25': 2522, '2026-11-26': 2522, '2026-11-27': 2522, '2026-11-28': 2400 };
  assert.deepEqual(energyBalance(days, burned), {
    burned: 12610, consumed: 9840, days: 5, counted: 5, kind: 'deficit', difference: 2770, perDay: 554,
  });
});

test('surplus and balanced', () => {
  assert.equal(energyBalance([intake(23, 3000)], { '2026-11-23': 2500 })?.kind, 'surplus');
  assert.equal(energyBalance([intake(23, 2480)], { '2026-11-23': 2500 })?.kind, 'balanced');
});

test('counted days without Health data stay out of the balance', () => {
  const r = energyBalance([intake(23, 2000), intake(24, 5000)], { '2026-11-23': 2500 });
  assert.equal(r?.days, 1);
  assert.equal(r?.counted, 2);
  assert.equal(r?.consumed, 2000);
  assert.equal(r?.burned, 2500);
});

test('no Health data means no balance', () => {
  assert.equal(energyBalance([intake(23, 2000)], {}), null);
  assert.equal(energyBalance([intake(23, 2000)], { '2026-11-23': 0 }), null);
});

test('dayBurnedText shows the day total burned, or nothing without Health data', () => {
  assert.equal(dayBurnedText(2340.4), '2,340 kcal burned');
  assert.equal(dayBurnedText(0), null);
  assert.equal(dayBurnedText(undefined), null);
});

test('dayBalance: deficit when burned exceeds eaten', () => {
  assert.deepEqual(dayBalance(1840.4, 2340.6), { burned: 2341, kind: 'deficit', difference: 501 });
});

test('dayBalance: surplus when eaten exceeds burned', () => {
  assert.deepEqual(dayBalance(2600, 2340), { burned: 2340, kind: 'surplus', difference: 260 });
});

test('dayBalance: balanced within 50 kcal', () => {
  assert.deepEqual(dayBalance(2300, 2340), { burned: 2340, kind: 'balanced', difference: 40 });
});

test('dayBalance: null without burned data', () => {
  assert.equal(dayBalance(1800, undefined), null);
  assert.equal(dayBalance(1800, 0), null);
});
