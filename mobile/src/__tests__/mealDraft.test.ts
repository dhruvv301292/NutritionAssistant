import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEditReply, type MealDraft } from '../mealDraft.ts';

const meal = (saved: boolean): MealDraft => ({ messages: ['x'], rows: [], started: true, saved, saving: false, savedSlot: null });
const added = [{ food_name: 'cookie', quantity: 40, unit: 'g', parsed_quantity: 1, parsed_unit: 'count',
  draft: { id: 0, name: 'cookie', calories: 450, protein: 5, carbs: 60, fat: 20, fiber: 2, sodium: 300, form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' },
  ambiguous: false }];

test('an edit reply that arrives after the meal was logged leaves the logged meal alone', () => {
  const m = meal(true);
  assert.equal(applyEditReply(m, [], added as never), m);
});

test('an edit reply updates an unlogged meal', () => {
  assert.equal(applyEditReply(meal(false), [], added as never).rows.length, 1);
});
