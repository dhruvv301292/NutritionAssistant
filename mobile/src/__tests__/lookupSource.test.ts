import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceLabel } from '../lookupSource.ts';
import type { Food } from '../types/api.ts';

const food: Food = { id: 0, name: 'Croque Monsieur', calories: 300, protein: 11, carbs: 24, fat: 16.5, fiber: 0, sodium: 570,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'llm' };

test('a draft read from a page names the site', () => {
  assert.equal(sourceLabel({ ...food, lookup_source: 'https://www.tljus.com/menus/breads/croque-monsieur' }, true), 'from tljus.com');
});

test('a draft without a source is an AI estimate', () => {
  assert.equal(sourceLabel(food, true), 'AI estimate');
});

test('a draft from a label photo says so', () => {
  assert.equal(sourceLabel({ ...food, lookup_source: 'label' }, true), 'label photo');
});

test('saved foods come from the DB, yours or shared', () => {
  assert.equal(sourceLabel({ ...food, id: 44, source: 'user', owner_user_id: 1 }, false), 'DB · yours');
  assert.equal(sourceLabel({ ...food, id: 19 }, false), 'DB · llm');
  assert.equal(sourceLabel({ ...food, id: 3, source: 'usda' }, false), 'DB · usda');
});

test('a malformed source URL falls back to AI estimate', () => {
  assert.equal(sourceLabel({ ...food, lookup_source: 'not a url' }, true), 'AI estimate');
});
