import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cookedLine, isCookedVersion, parseYield } from '../cooked.ts';
import type { Food } from '../types/api.ts';

const food = (extra: Partial<Food> = {}): Food => ({
  id: 11,
  name: 'Ground Chicken (cooked)',
  calories: 266.67,
  protein: 26.67,
  carbs: 0,
  fat: 10,
  fiber: 0,
  sodium: 100,
  form: 'solid',
  unit: 'g',
  unitquantity: 100,
  source: 'user',
  ...extra,
});

test('cookedLine shows the ratio without trailing zeros', () => {
  assert.equal(cookedLine(food({ cooked_from_food_id: 10, cooked_yield: 0.75 })), 'from your raw label · ratio 0.75 ✎');
  assert.equal(cookedLine(food({ cooked_from_food_id: 10, cooked_yield: 3 })), 'from your raw label · ratio 3 ✎');
  assert.equal(cookedLine(food({ cooked_from_food_id: 10, cooked_yield: 0.8 })), 'from your raw label · ratio 0.8 ✎');
});

test('isCookedVersion is true only for a linked cooked version', () => {
  assert.equal(isCookedVersion(food({ cooked_from_food_id: 10, cooked_yield: 0.75 })), true);
  assert.equal(isCookedVersion(food()), false);
});

test('parseYield accepts ratios from 0.2 to 5 only', () => {
  assert.equal(parseYield('0.75'), 0.75);
  assert.equal(parseYield('3'), 3);
  assert.equal(parseYield('0.2'), 0.2);
  assert.equal(parseYield('0'), null);
  assert.equal(parseYield('5.5'), null);
  assert.equal(parseYield('abc'), null);
  assert.equal(parseYield(''), null);
});
