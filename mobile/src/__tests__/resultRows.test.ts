import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountChipText, basisLabel, canLog, macroLine, mealTotal, valuesChipText, type ResultRow } from '../resultRows.ts';
import type { Food } from '../types/api.ts';

const whey: Food = { id: 1, name: 'Whey Protein', calories: 400, protein: 80, carbs: 10, fat: 5, fiber: 1.4, sodium: 210,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' };
const coke: Food = { ...whey, id: 2, name: 'Diet Coke', calories: 0.4, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 12,
  form: 'liquid', unit: 'ml' };
const row = (food: Food | null, quantity: number, extra: Partial<ResultRow> = {}): ResultRow =>
  ({ key: String(Math.random()), name: food?.name ?? 'x', food, isDraft: false, quantity, unit: food?.unit ?? 'g', ...extra });

const wheyScoop: Food = { ...whey, serving_size: 31 };

test('values chip shows kcal per serving when the food has a serving size', () => {
  assert.equal(valuesChipText(wheyScoop), '124 kcal / serving');
});

test('values chip falls back to kcal per 100 of the unit without a serving size', () => {
  assert.equal(valuesChipText(whey), '400 kcal / 100g');
  assert.equal(valuesChipText(coke), '0 kcal / 100ml');
});

test('macro line is per serving when the food has a serving size', () => {
  assert.deepEqual(macroLine(wheyScoop, ['fiber', 'sodium']).map((m) => `${m.label} ${m.value}`), ['P 25', 'C 3', 'F 2', 'Fb 0', 'Na 65']);
});

test('macro line always has P, C, F and adds fiber/sodium only when tracked', () => {
  assert.deepEqual(macroLine(whey, []).map((m) => `${m.label} ${m.value}`), ['P 80', 'C 10', 'F 5']);
  assert.deepEqual(macroLine(whey, ['fiber', 'sodium']).map((m) => `${m.label} ${m.value}`), ['P 80', 'C 10', 'F 5', 'Fb 1', 'Na 210']);
  assert.equal(macroLine(whey, [])[0].key, 'protein');
});

test('basis label names the serving size, or 100 of the unit', () => {
  assert.equal(basisLabel(wheyScoop), 'per 31g serving');
  assert.equal(basisLabel({ ...coke, serving_size: 354.9 }), 'per 355ml serving');
  assert.equal(basisLabel(whey), 'per 100g');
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

import { rowsFromItems, pickCandidate } from '../resultRows.ts';
import type { ItemResult } from '../types/api.ts';

const item = (extra: Partial<ItemResult>): ItemResult =>
  ({ food_name: 'whey', quantity: 30, unit: 'g', parsed_quantity: 30, parsed_unit: 'g', ambiguous: false, ...extra });

test('rowsFromItems maps matched, draft, ambiguous and missing items', () => {
  const rows = rowsFromItems([
    item({ matched_food: whey }),
    item({ draft: { ...coke, id: 0 }, quantity: 355, unit: 'ml' }),
    item({ ambiguous: true, quantity: 0, unit: '', candidates: [{ food: whey, quantity: 50, unit: 'g' }] }),
    item({ error: 'no matching food found', error_kind: 'not_found', quantity: 0, unit: '' }),
  ]);
  assert.equal(rows[0].food?.id, 1);
  assert.equal(rows[0].isDraft, false);
  assert.equal(rows[1].isDraft, true);
  assert.equal(rows[1].unit, 'ml');
  assert.equal(rows[2].food, null);
  assert.equal(rows[2].candidates?.length, 1);
  assert.equal(rows[3].food, null);
  assert.equal(rows[3].errorKind, 'not_found');
  assert.equal(new Set(rows.map((r) => r.key)).size, 4);
});

test('rowsFromItems keeps a matched food with a conversion error so the amount can be fixed', () => {
  const [r] = rowsFromItems([item({ matched_food: whey, quantity: 0, error_kind: 'unit_conversion' })]);
  assert.equal(r.food?.id, 1);
  assert.equal(r.unit, 'g');
  assert.equal(r.quantity, 0);
});

test('pickCandidate resolves an ambiguous row', () => {
  const [r] = rowsFromItems([item({ ambiguous: true, candidates: [{ food: whey, quantity: 113, unit: 'g' }] })]);
  const picked = pickCandidate(r, r.candidates![0]);
  assert.equal(picked.food?.id, 1);
  assert.equal(picked.quantity, 113);
  assert.equal(picked.candidates, undefined);
});
