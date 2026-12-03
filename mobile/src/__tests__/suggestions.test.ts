import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inPairs, isSuggested, loggedInSlot, toggleSuggestion } from '../suggestions.ts';
import type { ResultRow } from '../resultRows.ts';

const rice = { id: 7, name: 'Rice', calories: 130, protein: 3, carbs: 28, fat: 0, fiber: 0, sodium: 1, form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' };
const sugg = { food: rice, quantity: 200, unit: 'g' } as never;
const other: ResultRow = { key: 'a', name: 'Soup', food: { ...rice, id: 9, name: 'Soup' } as never, isDraft: false, quantity: 300, unit: 'g' };

test('ticking adds the food at its usual amount', () => {
  const out = toggleSuggestion([other], sugg);
  assert.equal(out.length, 2);
  assert.equal(out[0], other);
  assert.equal(out[1].food?.id, 7);
  assert.equal(out[1].quantity, 200);
  assert.equal(out[1].isDraft, false);
  assert.equal(isSuggested(out, 7), true);
});

test('unticking removes every row of that food and keeps the rest', () => {
  const ticked = toggleSuggestion([other], sugg);
  const out = toggleSuggestion(ticked, sugg);
  assert.deepEqual(out, [other]);
  assert.equal(isSuggested(out, 7), false);
});

test('a food already on the card from a typed message counts as ticked', () => {
  const typed: ResultRow = { key: 'b', name: 'Rice', food: rice as never, isDraft: false, quantity: 150, unit: 'g' };
  assert.equal(isSuggested([typed], 7), true);
  assert.deepEqual(toggleSuggestion([typed], sugg), []);
});

test('usual foods go two to a row', () => {
  assert.deepEqual(inPairs([1, 2, 3, 4, 5]), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(inPairs([]), []);
});

const item = (name: string, calories: number) =>
  ({ id: 1, food_id: 1, food: { name } as never, quantity: 100, unit: 'g', nutrition: { calories } as never });
const meal = (slot: string, title: string | undefined, items: ReturnType<typeof item>[]) =>
  ({ id: 1, user_id: 1, logged_at: '', slot, title, items } as never);

test('already-logged meals for the slot, with what was in them', () => {
  const meals = [
    meal('lunch', 'Chicken & Rice', [item('Chicken thigh', 300), item('White rice', 195.4)]),
    meal('dinner', 'Soup', [item('Soup', 200)]),
    meal('lunch', undefined, [item('Apple', 95)]),
  ];
  assert.deepEqual(loggedInSlot(meals, 'lunch'), [
    { title: 'Chicken & Rice', foods: 'Chicken thigh, White rice', calories: 495 },
    { title: 'Apple', foods: '', calories: 95 },
  ]);
  assert.deepEqual(loggedInSlot(meals, 'breakfast'), []);
});
