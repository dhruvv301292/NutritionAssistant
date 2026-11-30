import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountChipText, canLog, mealTotal, valuesChipText, type ResultRow } from '../resultRows.ts';
import type { Food } from '../types/api.ts';

const whey: Food = { id: 1, name: 'Whey Protein', calories: 400, protein: 80, carbs: 10, fat: 5, fiber: 1.4, sodium: 210,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' };
const coke: Food = { ...whey, id: 2, name: 'Diet Coke', calories: 0.4, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 12,
  form: 'liquid', unit: 'ml' };
const row = (food: Food | null, quantity: number, extra: Partial<ResultRow> = {}): ResultRow =>
  ({ key: String(Math.random()), name: food?.name ?? 'x', food, isDraft: false, quantity, unit: food?.unit ?? 'g', ...extra });

test('values chip always shows kcal, P, C, F per 100 of the unit', () => {
  assert.equal(valuesChipText(whey, []), '400 kcal · P80 C10 F5 /100g');
  assert.equal(valuesChipText(coke, []), '0 kcal · P0 C0 F0 /100ml');
});

test('values chip adds fiber and sodium only when tracked', () => {
  assert.equal(valuesChipText(whey, ['fiber', 'sodium']), '400 kcal · P80 C10 F5 Fb1 Na210 /100g');
  assert.equal(valuesChipText(whey, ['protein']), '400 kcal · P80 C10 F5 /100g');
});

test('amount chip rounds and shows the unit', () => {
  assert.equal(amountChipText(row(whey, 113.398)), '113 g');
  assert.equal(amountChipText(row(coke, 355)), '355 ml');
});

test('amount chip asks for an amount on a conversion error', () => {
  assert.equal(amountChipText(row(whey, 0, { errorKind: 'unit_conversion' })), 'set amount');
});

test('meal total sums rows with a food and an amount', () => {
  const t = mealTotal([row(whey, 30), row(coke, 355), row(null, 10)]);
  assert.ok(Math.abs(t.calories - (120 + 1.42)) < 1e-6);
  assert.equal(t.protein, 24);
});

test('canLog needs at least one row and every row resolved with an amount', () => {
  assert.equal(canLog([]), false);
  assert.equal(canLog([row(whey, 30)]), true);
  assert.equal(canLog([row(whey, 30), row(null, 0, { candidates: [] })]), false);
  assert.equal(canLog([row(whey, 0)]), false);
});
