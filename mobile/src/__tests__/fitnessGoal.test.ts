import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitnessCalorieGoal, fitnessGoalOptions, restingDaysInWindow } from '../fitnessGoal.ts';

test('goal is Move goal plus average resting calories', () => {
  assert.deepEqual(fitnessCalorieGoal(600, [1900, 2000, 1950]), { moveGoal: 600, restingAvg: 1950, total: 2550 });
});

test('total rounds to the nearest 10', () => {
  assert.deepEqual(fitnessCalorieGoal(600, [1953]), { moveGoal: 600, restingAvg: 1953, total: 2550 });
});

test('days without resting data are skipped, not averaged as 0', () => {
  assert.equal(fitnessCalorieGoal(600, [0, 2000, 0])?.restingAvg, 2000);
});

test('no resting data or no Move goal gives nothing to import', () => {
  assert.equal(fitnessCalorieGoal(600, []), null);
  assert.equal(fitnessCalorieGoal(600, [0, 0]), null);
  assert.equal(fitnessCalorieGoal(0, [2000]), null);
  assert.equal(fitnessCalorieGoal(null, [2000]), null);
});

test('only whole days inside the window count as resting days', () => {
  const start = new Date(2026, 10, 24);
  const today = new Date(2026, 11, 1);
  const day = (d: number, kcal: number) => ({ startDate: new Date(2026, 10, d), kcal });
  const buckets = [
    day(23, 15), // sliver before the window (a sample crossing midnight)
    day(24, 1800), day(25, 1800), day(26, 1800), day(27, 1800), day(28, 1800), day(29, 1800), day(30, 1800),
    { startDate: today, kcal: 20 }, // sliver of today
  ];
  assert.deepEqual(restingDaysInWindow(buckets, start, today), [1800, 1800, 1800, 1800, 1800, 1800, 1800]);
});

test('maintain, lose and gain options are maintenance, -500 and +500', () => {
  assert.deepEqual(fitnessGoalOptions(2550), { maintain: 2550, lose: 2050, gain: 3050 });
});

test('lose never goes below zero', () => {
  assert.equal(fitnessGoalOptions(300).lose, 0);
});
