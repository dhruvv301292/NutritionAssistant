import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipeBatchLine, recipePer100Line } from '../recipeListText.ts';
import type { Recipe } from '../types/api.ts';

const recipe = (extra: Partial<Recipe> = {}): Recipe => ({
  id: 1, title: 'Chicken rice bowl', form: 'solid', food_id: 9, ingredients: [], batch_size: 990, serving_size: 100,
  per_100: { calories: 156.6, protein: 10, carbs: 16.04, fat: 5.46, fiber: 1, sodium: 2 }, ...extra,
});

test('batch line uses g for solids and ml for liquids', () => {
  assert.equal(recipeBatchLine(recipe()), 'Chicken rice bowl · 990 g batch');
  assert.equal(recipeBatchLine(recipe({ title: 'Soup', form: 'liquid', batch_size: 1200.4 })), 'Soup · 1,200 ml batch');
});

test('per-100 line rounds kcal and shows macros to one decimal without trailing zero', () => {
  assert.equal(recipePer100Line(recipe()), '157 kcal · 10P 16C 5.5F per 100 g');
  assert.equal(recipePer100Line(recipe({ form: 'liquid' })), '157 kcal · 10P 16C 5.5F per 100 ml');
});
