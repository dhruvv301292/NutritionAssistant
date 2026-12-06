import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipeServingLine } from '../recipeListText.ts';
import type { Recipe } from '../types/api.ts';

const recipe = (extra: Partial<Recipe> = {}): Recipe => ({
  id: 1, title: 'Chicken rice bowl', form: 'solid', food_id: 9, ingredients: [], batch_size: 990, serving_size: 100,
  per_100: { calories: 156.6, protein: 10, carbs: 16.04, fat: 5.46, fiber: 1, sodium: 2 }, ...extra,
});

test('serving line scales per-100 values to the serving, kcal rounded and macros to one decimal', () => {
  assert.equal(recipeServingLine(recipe()), '157 kcal · 10P 16C 5.5F per 100 g serving');
  assert.equal(recipeServingLine(recipe({ serving_size: 250 })), '392 kcal · 25P 40.1C 13.7F per 250 g serving');
});

test('serving line uses ml for liquids and rounds the serving size', () => {
  assert.equal(
    recipeServingLine(recipe({ form: 'liquid', serving_size: 577.361 })),
    '904 kcal · 57.7P 92.6C 31.5F per 577 ml serving'
  );
});
