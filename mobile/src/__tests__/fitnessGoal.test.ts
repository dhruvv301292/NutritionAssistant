import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitnessCalorieGoal } from '../fitnessGoal.ts';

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
