import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brandedName, ratioText, recipeBatchSize, recipePer100, recipeSaveRequest, type RecipeRow } from '../recipeCard.ts';
import type { Food } from '../types/api.ts';

// Same fixture as Go's specIngredients: 500 g chicken x0.75 + 200 g dry rice
// x3 + 15 g oil = 990 g, about 156.6 kcal per 100 g.
const food = (id: number, calories: number, extra: Partial<Food> = {}): Food => ({
  id, name: `f${id}`, calories, protein: calories / 10, carbs: calories / 20, fat: calories / 30, fiber: 1, sodium: 2,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm', ...extra,
});
const row = (f: Food | null, quantity: number, cookedYield: number | null, extra: Partial<RecipeRow> = {}): RecipeRow =>
  ({ key: `k${f?.id}`, name: f?.name ?? 'x', food: f, isDraft: false, quantity, unit: f?.unit ?? 'g', cookedYield, ...extra });

const spec = (): RecipeRow[] => [
  row(food(1, 142), 500, 0.75),
  row(food(2, 360), 200, 3),
  row(food(3, 800), 15, null),
];

test('batch size is the sum of quantity x cooked yield', () => {
  assert.ok(Math.abs(recipeBatchSize(spec()) - 990) < 1e-9);
});

test('per 100 matches the spec example', () => {
  assert.ok(Math.abs(recipePer100(spec()).calories - 156.6) < 0.1);
});

test('ml counts as grams and unresolved rows count 0', () => {
  const rows = [row(food(1, 50, { unit: 'ml' }), 300, null), row(food(2, 400), 31, null), row(null, 100, 2), row(food(3, 100), 0, 2)];
  assert.equal(recipeBatchSize(rows), 331);
});

test('per 100 of an empty recipe is zero', () => {
  assert.equal(recipePer100([]).calories, 0);
});

test('ratio text shows raw to cooked weight, or nothing without a ratio', () => {
  assert.equal(ratioText(row(food(1, 142), 500, 0.75)), '500 g → 375 g cooked ×0.75');
  assert.equal(ratioText(row(food(2, 360), 200, 3)), '200 g → 600 g cooked ×3');
  assert.equal(ratioText(row(food(3, 800), 15, null)), null);
});

test('save request carries food ids, drafts, flags and entered amounts', () => {
  const rows = [
    row(food(1, 142), 500, 0.75, { enteredQuantity: 1, enteredUnit: 'lb' }),
    row(food(9, 100), 30, null, { isDraft: true, fromLabel: true, edited: true }),
    row(null, 5, null),
  ];
  const req = recipeSaveRequest('Chicken rice', 'solid', rows, 250);
  assert.equal(req.title, 'Chicken rice');
  assert.equal(req.serving_size, 250);
  assert.equal(req.form, 'solid');
  assert.equal(req.ingredients.length, 2);
  assert.deepEqual(req.ingredients[0], { food_id: 1, draft: null, edited: false, from_label: false, quantity: 500,
    cooked_yield: 0.75, entered_quantity: 1, entered_unit: 'lb' });
  assert.equal(req.ingredients[1].food_id, null);
  assert.equal(req.ingredients[1].draft?.id, 9);
  assert.equal(req.ingredients[1].edited, true);
  assert.equal(req.ingredients[1].from_label, true);
  assert.equal(req.ingredients[1].cooked_yield, null);
  assert.equal(req.ingredients[1].entered_quantity, null);
});

test('ratio text shows a long-float ratio with at most 2 decimals', () => {
  assert.equal(ratioText(row(food(1, 142), 300, 2.3333333333)), '300 g → 700 g cooked ×2.33');
});

test('brandedName prefixes the brand only when the name lacks it', () => {
  assert.equal(brandedName({ name: 'Whey Protein', brand: 'Ascent' }), 'Ascent Whey Protein');
  assert.equal(brandedName({ name: 'Ascent Native Fuel Whey', brand: 'Ascent' }), 'Ascent Native Fuel Whey');
  assert.equal(brandedName({ name: 'native fuel by ASCENT', brand: 'Ascent' }), 'native fuel by ASCENT');
  assert.equal(brandedName({ name: 'Jasmine Rice' }), 'Jasmine Rice');
});

test('a batch weighed after cooking replaces the cooking ratios', () => {
  assert.equal(recipeBatchSize(spec(), 1100), 1100);
  // (710 + 720 + 120) kcal over 1100 g, as Go's Per100.
  assert.ok(Math.abs(recipePer100(spec(), 1100).calories - (1550 / 1100) * 100) < 1e-9);
  assert.equal(recipeSaveRequest('x', 'solid', spec(), 100, 1100).cooked_weight, 1100);
  assert.equal(recipeSaveRequest('x', 'solid', spec()).cooked_weight, null);
});
