import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSuggested, toggleSuggestion } from '../suggestions.ts';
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
