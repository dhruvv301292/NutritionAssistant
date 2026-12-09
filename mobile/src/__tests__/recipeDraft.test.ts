import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  afterReply,
  appendDraft,
  batchText,
  canSaveRecipe,
  cardFromRecipe,
  cookedWeightValue,
  defaultServing,
  draftRequest,
  NEW_FLOW,
  rowsFromDraft,
  rowsFromRecipe,
  serverMessage,
  servingValue,
  setRowQuantity,
  skipRequest,
} from '../recipeDraft.ts';
import type { RecipeRow } from '../recipeCard.ts';
import type { DraftIngredient, Food, Recipe, RecipeDraft } from '../types/api.ts';

const food = (id: number, extra: Partial<Food> = {}): Food => ({
  id, name: `f${id}`, calories: 100, protein: 10, carbs: 5, fat: 3, fiber: 1, sodium: 2,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm', ...extra,
});
const ing = (extra: Partial<DraftIngredient>): DraftIngredient => ({
  name: 'rice', quantity: 200, unit: 'g', cooked_yield: null, entered_quantity: 200, entered_unit: 'g', from_label: false, ...extra,
});
const label = { label: 'Kirkland ground chicken', values: food(0) };

// --- questions ---

test('the first prompt may get a question', () => {
  assert.deepEqual(draftRequest(NEW_FLOW, 'chicken rice', [], false), { text: 'chicken rice', skip_questions: false, labels: [] });
});

test('a question is remembered with the original prompt and labels', () => {
  const req = draftRequest(NEW_FLOW, 'chicken rice', [label], false);
  const flow = afterReply(NEW_FLOW, req, { question: 'Which brand?', batch_size: 0, per_100: food(0) });
  assert.deepEqual(flow, { pending: { original: 'chicken rice', labels: [label], question: 'Which brand?' }, asked: true });
});

test('an answer is sent as original + newline + answer, skipping questions, with the original labels', () => {
  const flow = { pending: { original: 'chicken rice', labels: [label], question: 'Which brand?' }, asked: true };
  assert.deepEqual(draftRequest(flow, 'Kirkland, 200 g rice', [], false), {
    text: 'chicken rice\nKirkland, 200 g rice', skip_questions: true, labels: [label],
  });
});

test('Skip sends the original prompt with skip_questions', () => {
  const pending = { original: 'chicken rice', labels: [label], question: 'Which brand?' };
  assert.deepEqual(skipRequest(pending), { text: 'chicken rice', skip_questions: true, labels: [label] });
});

test('a card reply clears the question but questions stay used up', () => {
  const flow = { pending: { original: 'a', labels: [], question: 'q' }, asked: true };
  const req = draftRequest(flow, 'b', [], false);
  const next = afterReply(flow, req, { ingredients: [], batch_size: 0, per_100: food(0) });
  assert.deepEqual(next, { pending: null, asked: true });
  assert.equal(draftRequest(next, 'more', [], false).skip_questions, true);
});

test('prompts after the card exists never ask', () => {
  assert.equal(draftRequest(NEW_FLOW, 'add 1 tbsp oil', [], true).skip_questions, true);
});

test('a question returned for a skipping request is not asked again', () => {
  const req = draftRequest(NEW_FLOW, 'x', [], true);
  assert.deepEqual(afterReply(NEW_FLOW, req, { question: 'q', batch_size: 0, per_100: food(0) }), NEW_FLOW);
});

// --- rows ---

test('rows from a draft: matched food, unsaved draft, candidates and said amount', () => {
  const rows = rowsFromDraft([
    ing({ name: 'chicken', brand: 'Kirkland', food: food(1), quantity: 453.6, cooked_yield: 0.75, entered_quantity: 1, entered_unit: 'lb' }),
    ing({ draft: food(0, { name: 'oil' }), quantity: 13.6, entered_quantity: 1, entered_unit: 'tbsp', from_label: true }),
    ing({ candidates: [{ food: food(3), quantity: 200, unit: 'g' }] }),
  ]);
  assert.equal(rows[0].food?.id, 1);
  assert.equal(rows[0].isDraft, false);
  assert.equal(rows[0].name, 'Kirkland chicken');
  assert.equal(rows[0].cookedYield, 0.75);
  assert.deepEqual(rows[0].said, { quantity: 1, unit: 'lb' });
  assert.equal(rows[0].enteredQuantity, 1);
  assert.equal(rows[0].enteredUnit, 'lb');
  assert.equal(rows[1].isDraft, true);
  assert.equal(rows[1].fromLabel, true);
  assert.deepEqual(rows[1].said, { quantity: 1, unit: 'tbsp' });
  assert.equal(rows[2].food, null);
  assert.equal(rows[2].candidates?.length, 1);
  assert.notEqual(rows[0].key, rows[1].key);
});

test('rows from a saved recipe keep ratio and entered amounts', () => {
  const recipe: Recipe = {
    id: 5, title: 'Bowl', form: 'solid', food_id: 9, batch_size: 990, serving_size: 100, per_100: food(0), cooked_weight: null,
    ingredients: [{ food: food(1), quantity: 100, cooked_yield: 3, entered_quantity: 2, entered_unit: 'count' }],
  };
  const [row] = rowsFromRecipe(recipe);
  assert.equal(row.food?.id, 1);
  assert.equal(row.isDraft, false);
  assert.equal(row.cookedYield, 3);
  assert.equal(row.enteredQuantity, 2);
  assert.equal(row.said, undefined);
});

test('setting the amount by hand clears said and the entered amount together', () => {
  const [row] = rowsFromDraft([ing({ food: food(1), quantity: 453.6, entered_quantity: 1, entered_unit: 'lb', error_kind: 'unit_conversion' })]);
  const out = setRowQuantity(row, 500);
  assert.equal(out.quantity, 500);
  assert.equal(out.said, undefined);
  assert.equal(out.enteredQuantity, undefined);
  assert.equal(out.enteredUnit, undefined);
  assert.equal(out.errorKind, undefined);
});

test('a later draft appends rows and keeps the title and form', () => {
  const card = { title: 'My bowl', form: 'liquid' as const, rows: rowsFromDraft([ing({ food: food(1) })]) };
  const res: RecipeDraft = { title: 'Other', form: 'solid', ingredients: [ing({ food: food(2) })], batch_size: 0, per_100: food(0) };
  const out = appendDraft(card, res);
  assert.equal(out.title, 'My bowl');
  assert.equal(out.form, 'liquid');
  assert.deepEqual(out.rows.map((r) => r.food?.id), [1, 2]);
});

test('the first draft starts the card from the suggestion', () => {
  const res: RecipeDraft = { title: 'Chicken rice', form: 'solid', ingredients: [ing({ food: food(2) })], batch_size: 0, per_100: food(0) };
  const out = appendDraft(null, res);
  assert.equal(out.title, 'Chicken rice');
  assert.equal(out.form, 'solid');
  assert.equal(out.rows.length, 1);
});

// --- save ---

const ok = (extra: Partial<RecipeRow> = {}): RecipeRow =>
  ({ key: 'k', name: 'x', food: food(1), isDraft: false, quantity: 100, unit: 'g', cookedYield: null, ...extra });

test('Save needs a title, at least one row, and every row resolved with an amount', () => {
  assert.equal(canSaveRecipe('Bowl', [ok()]), true);
  assert.equal(canSaveRecipe('  ', [ok()]), false);
  assert.equal(canSaveRecipe('Bowl', []), false);
  assert.equal(canSaveRecipe('Bowl', [ok(), ok({ food: null })]), false);
  assert.equal(canSaveRecipe('Bowl', [ok({ quantity: 0 })]), false);
});

test('Save also needs a serving above 0 when one is given', () => {
  assert.equal(canSaveRecipe('Bowl', [ok()], 100), true);
  assert.equal(canSaveRecipe('Bowl', [ok()], 0), false);
  assert.equal(canSaveRecipe('Bowl', [ok()], NaN), false);
  assert.equal(canSaveRecipe('Bowl', [ok()], -5), false);
});

// --- serving ---

test('default serving: the whole batch for a drink, 100 g for a solid', () => {
  assert.equal(defaultServing('liquid', 450), 450);
  assert.equal(defaultServing('solid', 990), 100);
});

test('an unedited serving follows the default as rows and form change', () => {
  const card = { title: 'Latte', form: 'liquid' as const, rows: [ok({ quantity: 300 })], serving: null };
  assert.equal(servingValue(card), 300);
  assert.equal(servingValue({ ...card, rows: [ok({ quantity: 300 }), ok({ key: 'k2', quantity: 50 })] }), 350);
  assert.equal(servingValue({ ...card, form: 'solid' }), 100);
  assert.equal(servingValue({ ...card, serving: undefined }), 300);
});

test('an edited serving is kept through row and form changes', () => {
  const card = { title: 'Latte', form: 'liquid' as const, rows: [ok({ quantity: 300 })], serving: '250' };
  assert.equal(servingValue(card), 250);
  assert.equal(servingValue({ ...card, form: 'solid', rows: [ok({ quantity: 900 })] }), 250);
  assert.equal(servingValue({ ...card, serving: '' }), 0);
  assert.equal(servingValue({ ...card, serving: 'abc' }), 0);
});

test('a saved recipe opens on its serving; one equal to the default keeps following it', () => {
  const recipe: Recipe = {
    id: 5, title: 'Latte', form: 'liquid', food_id: 9, batch_size: 300, serving_size: 300, per_100: food(0), cooked_weight: null,
    ingredients: [{ food: food(1, { form: 'liquid', unit: 'ml' }), quantity: 300, cooked_yield: null, entered_quantity: null, entered_unit: null }],
  };
  const followed = cardFromRecipe(recipe);
  assert.equal(followed.title, 'Latte');
  assert.equal(followed.form, 'liquid');
  assert.equal(followed.serving, null);
  assert.equal(servingValue(followed), 300);
  const chosen = cardFromRecipe({ ...recipe, serving_size: 150 });
  assert.equal(chosen.serving, '150');
  assert.equal(servingValue(chosen), 150);
});

test('batch text says cooked only for a solid with a ratio', () => {
  assert.equal(batchText(990, 'solid', true), 'Batch ≈ 990 g cooked');
  assert.equal(batchText(330, 'solid', false), 'Batch ≈ 330 g');
  assert.equal(batchText(600.4, 'liquid', true), 'Batch ≈ 600 ml');
});

test('server errors show their message', () => {
  assert.equal(serverMessage(new Error('{"error":"You already have a recipe with that name"}\n'), 'x'),
    'You already have a recipe with that name');
  assert.equal(serverMessage(new Error('request failed: 500'), 'Could not save.'), 'Could not save.');
  assert.equal(serverMessage('boom', 'Could not save.'), 'Could not save.');
});

// --- weighed after cooking ---

test('the weighed field counts only as a positive number', () => {
  const card = (cooked: string | null) => ({ title: 'x', form: 'solid' as const, rows: [], cooked });
  assert.equal(cookedWeightValue(card('1100')), 1100);
  assert.equal(cookedWeightValue(card(' 950.5 ')), 950.5);
  for (const t of [null, '', '0', '-3', 'abc']) assert.equal(cookedWeightValue(card(t)), null);
});

test('a draft with a weighed batch fills the field; a later one without keeps it', () => {
  const res: RecipeDraft = { title: 'Chili', form: 'solid', ingredients: [ing({ food: food(2) })], batch_size: 1100, per_100: food(0), cooked_weight: 1100 };
  const card = appendDraft(null, res);
  assert.equal(card.cooked, '1100');
  const more = appendDraft(card, { ingredients: [ing({ food: food(3) })], batch_size: 0, per_100: food(0) });
  assert.equal(more.cooked, '1100');
  const reweighed = appendDraft(more, { ingredients: [], batch_size: 0, per_100: food(0), cooked_weight: 1250 });
  assert.equal(reweighed.cooked, '1250');
});

test('a saved weighed recipe opens with its weight, and the default serving follows it', () => {
  const recipe: Recipe = {
    id: 5, title: 'Soup', form: 'liquid', food_id: 9, batch_size: 1400, serving_size: 1400, per_100: food(0), cooked_weight: 1400,
    ingredients: [{ food: food(1), quantity: 1000, cooked_yield: null, entered_quantity: null, entered_unit: null }],
  };
  const card = cardFromRecipe(recipe);
  assert.equal(card.cooked, '1400');
  assert.equal(card.serving, null);
  assert.equal(servingValue(card), 1400);
});

test('a weighed batch reads as exact', () => {
  assert.equal(batchText(1100, 'solid', true, true), 'Batch = 1100 g');
  assert.equal(batchText(990, 'solid', true), 'Batch ≈ 990 g cooked');
});
