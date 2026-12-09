import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipeServing } from '../recipeListText.ts';
import type { Recipe } from '../types/api.ts';

const recipe = (extra: Partial<Recipe> = {}): Recipe => ({
  id: 1, title: 'Chicken rice bowl', form: 'solid', food_id: 9, ingredients: [], batch_size: 990, serving_size: 100, cooked_weight: null,
  per_100: { calories: 156.6, protein: 10, carbs: 16.04, fat: 5.46, fiber: 1, sodium: 2 }, ...extra,
});

test('one serving in whole numbers: kcal, then protein, carbs and fat with their letters', () => {
  assert.deepEqual(recipeServing(recipe({ serving_size: 250 })), {
    calories: 392,
    macros: [
      { key: 'protein', letter: 'P', amount: 25 },
      { key: 'carbs', letter: 'C', amount: 40 },
      { key: 'fat', letter: 'F', amount: 14 },
    ],
  });
});

test('a liquid serving scales the same way (the whole latte batch)', () => {
  const s = recipeServing(recipe({ form: 'liquid', serving_size: 577.361 }));
  assert.equal(s.calories, 904);
  assert.deepEqual(s.macros.map((m) => m.amount), [58, 93, 32]);
});
