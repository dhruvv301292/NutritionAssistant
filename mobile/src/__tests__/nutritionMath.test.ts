// Run: node --test src/__tests__/nutritionMath.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foodPer100, per100ToPerServing, perServingToPer100, scale, toBasis } from '../nutritionMath.ts';
import type { Food } from '../types/api.ts';

const n = (calories: number, protein = 0, carbs = 0, fat = 0, fiber = 0, sodium = 0) =>
  ({ calories, protein, carbs, fat, fiber, sodium });
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} ≈ ${b}`);

test('scale gives nutrition for an amount from per-100 values', () => {
  const got = scale(n(400, 80, 10, 5), 30);
  assert.equal(got.calories, 120);
  assert.equal(got.protein, 24);
});

test('perServingToPer100 converts label values', () => {
  const got = perServingToPer100(n(120, 24, 3, 1.5), 31)!;
  close(got.calories, 387.0968);
  close(got.protein, 77.4194);
});

test('perServingToPer100 rejects a zero or negative serving', () => {
  assert.equal(perServingToPer100(n(120), 0), null);
  assert.equal(perServingToPer100(n(120), -5), null);
});

test('per100ToPerServing is the inverse', () => {
  const got = per100ToPerServing(n(400, 80), 31);
  close(got.calories, 124);
  close(got.protein, 24.8);
});

test('foodPer100 reads nutrient fields from a food', () => {
  const food = { id: 1, name: 'x', calories: 5, protein: 1, carbs: 2, fat: 3, fiber: 4, sodium: 6,
    form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' } as const;
  assert.deepEqual(foodPer100(food), n(5, 1, 2, 3, 4, 6));
});

const whey: Food = { id: 1, name: 'Whey', calories: 400, protein: 80, carbs: 10, fat: 5, fiber: 0, sodium: 0,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' };
const coke: Food = { ...whey, id: 2, name: 'Coke', form: 'liquid', unit: 'ml' };

test('toBasis converts parse units to the food g/ml', () => {
  assert.equal(toBasis(100, 'g', whey), 100);
  close(toBasis(2, 'oz', whey) as number, 56.699);
  assert.equal(toBasis(2, 'serving', { ...whey, serving_size: 31 }), 62);
  assert.equal(toBasis(1, 'count', { ...coke, piece_size: 355 }), 355);
});

test('toBasis is null when it cannot convert', () => {
  assert.equal(toBasis(1, 'serving', whey), null);
  assert.equal(toBasis(100, 'ml', whey), null);
  assert.equal(toBasis(1, 'cup', whey), null);
});

test('everyday units convert like the backend (oz on a drink is fluid ounces)', () => {
  assert.ok(Math.abs(toBasis(20, 'oz', coke)! - 591.47) < 0.01);
  assert.equal(toBasis(0.5, 'l', coke), 500);
  assert.ok(Math.abs(toBasis(2, 'tbsp', coke)! - 29.5736) < 0.001);
  assert.ok(Math.abs(toBasis(3, 'tsp', coke)! - 14.78676) < 0.001);
  assert.ok(Math.abs(toBasis(1.5, 'cup', coke)! - 354.882) < 0.001);
  assert.equal(toBasis(1.2, 'kg', whey), 1200);
  assert.ok(Math.abs(toBasis(2, 'lb', whey)! - 907.184) < 0.001);
  assert.ok(Math.abs(toBasis(8, 'oz', whey)! - 226.796) < 0.001);
  for (const u of ['l', 'tsp', 'tbsp', 'cup', 'ml']) assert.equal(toBasis(1, u, whey), null);
  for (const u of ['kg', 'lb', 'g']) assert.equal(toBasis(1, u, coke), null);
});

const recipe = { ...whey, is_recipe: true, serving_size: 100, batch_size: 990 } as Food;

test('toBasis: batch on a recipe is a share of the whole batch', () => {
  assert.equal(toBasis(0.5, 'batch', recipe), 495);
});

test('toBasis: batch on a recipe without a batch size is null', () => {
  assert.equal(toBasis(1, 'batch', { ...recipe, batch_size: undefined }), null);
});

test('toBasis: batch on a non-recipe food is null', () => {
  assert.equal(toBasis(1, 'batch', { ...whey, batch_size: 500 }), null);
});

test('toBasis: serving on a recipe uses its serving size', () => {
  assert.equal(toBasis(2, 'serving', recipe), 200);
});
