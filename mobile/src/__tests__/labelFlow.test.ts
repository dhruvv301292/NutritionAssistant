import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendRows, dropLastMessage, removeRow, type MealDraft } from '../mealDraft.ts';
import type { ResultRow } from '../resultRows.ts';

const draftFood = { id: 0, name: 'Matcha Langue de Chat', calories: 533, protein: 6, carbs: 57, fat: 31, fiber: 0, sodium: 98,
  form: 'solid', unit: 'g', unitquantity: 100, piece_size: 12, source: 'llm' };
const item = { food_name: 'Matcha Langue de Chat', quantity: 24, unit: 'g', parsed_quantity: 2, parsed_unit: 'count', draft: draftFood, ambiguous: false };
const meal = (over: Partial<MealDraft> = {}): MealDraft =>
  ({ messages: [], rows: [], started: false, saved: false, saving: false, savedSlot: null, ...over });

test('appendRows starts a meal with the label row as a draft', () => {
  const out = appendRows(meal(), [item] as never);
  assert.equal(out.started, true);
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].isDraft, true);
  assert.equal(out.rows[0].quantity, 24);
});

test('appendRows adds after existing rows and keeps them', () => {
  const existing = { key: 'a', name: 'Rice', food: null, isDraft: false, quantity: 150, unit: 'g' } as ResultRow;
  const out = appendRows(meal({ started: true, rows: [existing] }), [item] as never);
  assert.equal(out.rows.length, 2);
  assert.equal(out.rows[0], existing);
});

test('appendRows leaves a logged meal alone', () => {
  const m = meal({ started: true, saved: true });
  assert.equal(appendRows(m, [item] as never), m);
});

test('dropLastMessage removes a failed message and an emptied meal', () => {
  const photo = { kind: 'photo' as const, uri: 'u', amount: '2' };
  const text = { kind: 'text' as const, text: 'rice' };
  const kept = dropLastMessage([meal({ messages: [text, photo], started: true })], 0);
  assert.deepEqual(kept[0].messages, [text]);
  assert.deepEqual(dropLastMessage([meal({ messages: [photo] })], 0), []);
});

test('removing a row keeps the meal while rows remain', () => {
  const a = { key: 'a', name: 'Rice', food: null, isDraft: false, quantity: 1, unit: 'g' } as ResultRow;
  const b = { key: 'b', name: 'Soup', food: null, isDraft: false, quantity: 1, unit: 'g' } as ResultRow;
  const out = removeRow([meal({ started: true, rows: [a, b] })], 0, 'a');
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].rows.map((r) => r.key), ['b']);
});

test('removing the last row removes the whole meal card', () => {
  const a = { key: 'a', name: 'Rice', food: null, isDraft: false, quantity: 1, unit: 'g' } as ResultRow;
  const logged = meal({ started: true, saved: true, rows: [a] });
  const out = removeRow([logged, meal({ started: true, rows: [a], messages: [{ kind: 'text', text: 'rice' }] })], 1, 'a');
  assert.deepEqual(out, [logged]);
});
