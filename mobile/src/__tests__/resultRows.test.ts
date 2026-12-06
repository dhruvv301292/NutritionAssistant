import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountChipText, applyChanges, basisLabel, currentItems, canLog, macroLine, mealTotal, portionOf, valuesChipText, type ResultRow } from '../resultRows.ts';
import type { Food } from '../types/api.ts';

const whey: Food = { id: 1, name: 'Whey Protein', calories: 400, protein: 80, carbs: 10, fat: 5, fiber: 1.4, sodium: 210,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' };
const coke: Food = { ...whey, id: 2, name: 'Diet Coke', calories: 0.4, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 12,
  form: 'liquid', unit: 'ml' };
const row = (food: Food | null, quantity: number, extra: Partial<ResultRow> = {}): ResultRow =>
  ({ key: String(Math.random()), name: food?.name ?? 'x', food, isDraft: false, quantity, unit: food?.unit ?? 'g', ...extra });

const wheyScoop: Food = { ...whey, serving_size: 31 };

test('values chip shows kcal per serving when the food has a serving size', () => {
  assert.equal(valuesChipText(wheyScoop), '124 kcal');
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

const k = (key: string, r: ResultRow): ResultRow => ({ ...r, key });

test('applyChanges removes the referenced row', () => {
  const rows = [k('a', row(whey, 30)), k('b', row(coke, 355))];
  assert.deepEqual(applyChanges(rows, [{ op: 'remove', ref: 'b' }], []).map((r) => r.key), ['a']);
});

test('applyChanges updates an amount in the food unit', () => {
  const rows = [k('a', row(whey, 30, { errorKind: 'unit_conversion' }))];
  const out = applyChanges(rows, [{ op: 'update', ref: 'a', quantity: 425, unit: 'g' }], []);
  assert.equal(out[0].quantity, 425);
  assert.equal(out[0].errorKind, undefined);
});

test('applyChanges marks set amount when the unit cannot convert', () => {
  const rows = [k('a', row(whey, 30))];
  const out = applyChanges(rows, [{ op: 'update', ref: 'a', quantity: 1, unit: 'serving' }], []);
  assert.equal(out[0].food, whey);
  assert.equal(out[0].quantity, 0);
  assert.equal(out[0].errorKind, 'unit_conversion');
});

test('applyChanges ignores updates to rows without a food and unknown refs', () => {
  const rows = [k('a', row(null, 0))];
  const out = applyChanges(rows, [{ op: 'update', ref: 'a', quantity: 5, unit: 'g' }, { op: 'remove', ref: 'zz' }], []);
  assert.equal(out.length, 1);
  assert.equal(out[0], rows[0]);
});

test('applyChanges leaves untouched rows as the same objects', () => {
  const picked = k('a', row(whey, 40));
  const typed = k('b', row(coke, 500));
  const draft = k('c', row({ ...whey, id: 0, name: 'Draft' }, 20, { isDraft: true }));
  const rows = [picked, typed, draft, k('d', row(whey, 10))];
  const out = applyChanges(rows, [{ op: 'remove', ref: 'd' }], []);
  assert.equal(out[0], picked);
  assert.equal(out[1], typed);
  assert.equal(out[2], draft);
});

test('applyChanges appends added items after existing rows', () => {
  const rows = [k('a', row(whey, 30))];
  const added = [{ food_name: 'cookie', quantity: 40, unit: 'g', parsed_quantity: 1, parsed_unit: 'count', draft: { ...whey, name: 'cookie' }, ambiguous: false }];
  const out = applyChanges(rows, [], added as never);
  assert.deepEqual(out.map((r) => r.name), ['Whey Protein', 'cookie']);
  assert.equal(out[1].quantity, 40);
});

test('currentItems sends ref, name, amount and sizes', () => {
  const rows = [k('a', row({ ...whey, serving_size: 31 }, 62))];
  assert.deepEqual(currentItems(rows), [{ ref: 'a', name: 'Whey Protein', quantity: 62, unit: 'g', serving_size: 31, piece_size: null }]);
});

test('applyChanges treats g and ml as the same amount for an update', () => {
  const rows = [k('a', row(coke, 227))];
  const out = applyChanges(rows, [{ op: 'update', ref: 'a', quantity: 425, unit: 'g' }], []);
  assert.equal(out[0].quantity, 425);
  assert.equal(out[0].errorKind, undefined);
});

test('the card shows the amount as said beside the converted one', () => {
  const [latte] = rowsFromItems([
    item({ matched_food: coke, quantity: 591.47, unit: 'ml', parsed_quantity: 20, parsed_unit: 'oz' }),
  ]);
  assert.equal(amountChipText(latte), '20 oz · 591 ml');
  // Already in the basis unit, or counted in pieces/servings: just the amount.
  const [plain] = rowsFromItems([item({ matched_food: whey, quantity: 30, unit: 'g' })]);
  assert.equal(amountChipText(plain), '30 g');
  // An edit message saying "make it 16 oz" updates both.
  const [edited] = applyChanges([latte], [{ op: 'update', ref: latte.key, quantity: 16, unit: 'oz' } as never], []);
  assert.equal(amountChipText(edited), '16 oz · 473 ml');
});

test('an edit giving a volume of a solid uses the gram estimate', () => {
  const [pb] = rowsFromItems([item({ matched_food: whey, quantity: 30, unit: 'g' })]);
  const [edited] = applyChanges([pb], [{ op: 'update', ref: pb.key, quantity: 2, unit: 'tbsp', volume_in_g: 32 } as never], []);
  assert.equal(edited.quantity, 32);
  assert.equal(amountChipText(edited), '2 tbsp · 32 g');
});

test('recipe portions show as fractions of a batch with the grams', () => {
  const recipe = { ...whey, is_recipe: true, serving_size: 100, batch_size: 990 } as Food;
  const at = (q: number, grams: number) => amountChipText(row(recipe, grams, { said: { quantity: q, unit: 'batch' } }));
  assert.equal(at(0.5, 495), '½ batch · 495 g');
  assert.equal(at(0.333, 330), '⅓ batch · 330 g');
  assert.equal(at(0.667, 660), '⅔ batch · 660 g');
  assert.equal(at(0.25, 247.5), '¼ batch · 248 g');
  assert.equal(at(0.75, 742.5), '¾ batch · 743 g');
  assert.equal(at(0.4, 396), '0.4 batch · 396 g');
});

test('a batch amount said for a recipe food is kept as said', () => {
  const recipe = { ...whey, is_recipe: true, serving_size: 100, batch_size: 990 } as Food;
  const rows = rowsFromItems([{ food_name: 'Chili', quantity: 495, unit: 'g', parsed_quantity: 0.5, parsed_unit: 'batch', matched_food: recipe } as any]);
  assert.equal(amountChipText(rows[0]), '½ batch · 495 g');
});

const batchRecipe = { ...whey, is_recipe: true, serving_size: 300, batch_size: 990 } as Food;

test('recipe foods show values per 100 g, never per batch', () => {
  assert.equal(basisLabel(batchRecipe), 'per 100g');
  assert.equal(valuesChipText(batchRecipe), '400 kcal / 100g');
  assert.deepEqual(macroLine(batchRecipe, []).map((m) => `${m.label} ${m.value}`), ['P 80', 'C 10', 'F 5']);
});

test('portionOf offers servings for foods and recipes, nothing without a size', () => {
  assert.deepEqual(portionOf(wheyScoop), { name: 'serving', size: 31 });
  assert.deepEqual(portionOf(batchRecipe), { name: 'serving', size: 300 });
  assert.equal(portionOf(whey), null);
});

test('a batch edit on a recipe converts with batch_size, not the serving', () => {
  const [bowl] = rowsFromItems([item({ matched_food: batchRecipe, quantity: 300, unit: 'g' })]);
  const [edited] = applyChanges([bowl], [{ op: 'update', ref: bowl.key, quantity: 0.5, unit: 'batch' } as never], []);
  assert.equal(edited.quantity, 495);
  assert.equal(amountChipText(edited), '½ batch · 495 g');
});

test('a serving edit on a recipe uses its serving size', () => {
  const [bowl] = rowsFromItems([item({ matched_food: batchRecipe, quantity: 100, unit: 'g' })]);
  const [edited] = applyChanges([bowl], [{ op: 'update', ref: bowl.key, quantity: 2, unit: 'serving' } as never], []);
  assert.equal(edited.quantity, 600);
  assert.equal(amountChipText(edited), '600 g');
});
