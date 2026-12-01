import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caloriesDanger, overLimitWarning, tileDanger } from '../macros.ts';

const at = (h: number) => new Date(2026, 10, 30, h, 0);

test('sodium and fat glow only when more than 20% over the limit', () => {
  for (const key of ['sodium', 'fat'] as const) {
    assert.equal(tileDanger(key, 2400, 2000, null), false);
    assert.equal(tileDanger(key, 2401, 2000, null), true);
    assert.equal(tileDanger(key, 5000, 0, null), false);
  }
});

test('fiber glows above 55 g', () => {
  assert.equal(tileDanger('fiber', 55, 35, null), false);
  assert.equal(tileDanger('fiber', 56, 35, null), true);
});

test('fiber glows from dinner time today when under 30% of the goal', () => {
  assert.equal(tileDanger('fiber', 10, 35, at(16)), true);
  assert.equal(tileDanger('fiber', 10, 35, at(23)), true);
  assert.equal(tileDanger('fiber', 11, 35, at(18)), false); // 31%
  assert.equal(tileDanger('fiber', 0, 35, at(15)), false); // before dinner
});

test('low fiber does not glow on past days', () => {
  assert.equal(tileDanger('fiber', 0, 35, null), false);
});

test('protein and carbs never glow', () => {
  assert.equal(tileDanger('protein', 999, 140, at(20)), false);
  assert.equal(tileDanger('carbs', 999, 200, at(20)), false);
});

test('calories glow only when more than 20% over the goal', () => {
  assert.equal(caloriesDanger(2400, 2000), false);
  assert.equal(caloriesDanger(2401, 2000), true);
  assert.equal(caloriesDanger(3000, 0), false);
});

test('calories, fat and sodium show the warning icon only past the danger line (20% over)', () => {
  for (const key of ['calories', 'fat', 'sodium'] as const) {
    assert.equal(overLimitWarning(key, 2001, 2000), false);
    assert.equal(overLimitWarning(key, 2400, 2000), false);
    assert.equal(overLimitWarning(key, 2401, 2000), true);
    assert.equal(overLimitWarning(key, 50, 0), false);
  }
});

test('targets never show the warning icon', () => {
  for (const key of ['protein', 'fiber', 'carbs'] as const) {
    assert.equal(overLimitWarning(key, 999, 10), false);
  }
});
