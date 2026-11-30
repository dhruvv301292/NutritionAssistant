// Run: node --test src/__tests__/nutritionMath.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foodPer100, per100ToPerServing, perServingToPer100, scale } from '../nutritionMath.ts';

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
