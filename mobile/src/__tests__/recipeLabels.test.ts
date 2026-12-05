import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canSendPhotos, draftLabels, labelName, type LabelPhoto } from '../recipeLabels.ts';
import type { Food } from '../types/api.ts';

const values = (extra: Partial<Food> = {}): Food => ({
  id: 0, name: 'Ground Chicken', calories: 140, protein: 17, carbs: 0, fat: 8, fiber: 0, sodium: 70,
  form: 'solid', unit: 'g', unitquantity: 100, source: 'user', ...extra,
});
const photo = (extra: Partial<LabelPhoto>): LabelPhoto =>
  ({ id: 1, uri: 'file://a', base64: 'x', status: 'ready', label: 'Kirkland chicken', values: values(), ...extra });

test('the label field is prefilled from brand + name', () => {
  assert.equal(labelName(values({ brand: 'Kirkland' })), 'Kirkland Ground Chicken');
  assert.equal(labelName(values()), 'Ground Chicken');
  assert.equal(labelName(values({ name: '', brand: '' })), '');
});

test('send waits while a photo is reading or a read photo has no label', () => {
  assert.equal(canSendPhotos([]), true);
  assert.equal(canSendPhotos([photo({})]), true);
  assert.equal(canSendPhotos([photo({ status: 'reading', values: undefined })]), false);
  assert.equal(canSendPhotos([photo({ label: '   ' })]), false);
});

test('a photo that could not be read does not block the rest and is not sent', () => {
  const photos = [photo({ id: 1 }), photo({ id: 2, status: 'error', label: '', values: undefined })];
  assert.equal(canSendPhotos(photos), true);
  assert.deepEqual(draftLabels(photos), [{ label: 'Kirkland chicken', values: values() }]);
});

test('labels are trimmed', () => {
  assert.equal(draftLabels([photo({ label: '  Lundberg rice ' })])[0].label, 'Lundberg rice');
});
