import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allFoodsLoaded, withCorrectedFood, copyItems, copyLoggedAt, itemIdOf, moveBody, rowsFromMeal, slotAt } from '../mealDrag.ts';
import { backdatedLoggedAt } from '../dateUtils.ts';
import type { Food, MealLog } from '../types/api.ts';

const food = (id: number, name: string): Food => ({
  id,
  name,
  calories: 200,
  protein: 20,
  carbs: 10,
  fat: 5,
  fiber: 0,
  sodium: 50,
  form: 'solid',
  unit: 'g',
  unitquantity: 100,
  source: 'usda',
});

const meal: MealLog = {
  id: 42,
  user_id: 1,
  logged_at: '2026-12-03T12:30:00Z',
  slot: 'lunch',
  title: 'Chicken and rice',
  items: [
    { id: 7, food_id: 101, food: food(101, 'Chicken thigh'), quantity: 230, unit: 'g' },
    { id: 8, food_id: 102, food: food(102, 'White rice'), quantity: 150, unit: 'g' },
  ],
};

test('slotAt finds the slot section under the finger, and nothing between or outside sections', () => {
  const frames = [
    { slot: 'breakfast' as const, y: 100, height: 80 },
    { slot: 'lunch' as const, y: 200, height: 120 },
  ];
  assert.equal(slotAt(100, frames), 'breakfast');
  assert.equal(slotAt(179, frames), 'breakfast');
  assert.equal(slotAt(180, frames), null);
  assert.equal(slotAt(250, frames), 'lunch');
  assert.equal(slotAt(50, frames), null);
  assert.equal(slotAt(400, frames), null);
});

test('rowsFromMeal makes one editable row per item, keeping the item id', () => {
  const rows = rowsFromMeal(meal);
  assert.deepEqual(
    rows.map((r) => [r.name, r.quantity, r.unit, r.isDraft, itemIdOf(r)]),
    [
      ['Chicken thigh', 230, 'g', false, 7],
      ['White rice', 150, 'g', false, 8],
    ]
  );
});

test('moveBody sends the new slot and every item with its (edited) amount', () => {
  const rows = rowsFromMeal(meal).map((r) => (itemIdOf(r) === 8 ? { ...r, quantity: 120 } : r));
  assert.deepEqual(moveBody('dinner', rows), {
    slot: 'dinner',
    items: [
      { id: 7, quantity: 230 },
      { id: 8, quantity: 120 },
    ],
  });
});

test('copyItems sends each food with its amount', () => {
  assert.deepEqual(copyItems(rowsFromMeal(meal)), [
    { food_id: 101, quantity: 230 },
    { food_id: 102, quantity: 150 },
  ]);
});

test('a copy on a past day is backdated to that day; on today it is logged now', () => {
  assert.equal(copyLoggedAt('2026-12-01', '2026-12-03'), backdatedLoggedAt('2026-12-01'));
  assert.equal(copyLoggedAt('2026-12-03', '2026-12-03'), undefined);
});

test('a meal with a food that did not load cannot be moved or copied (it would lose that item)', () => {
  assert.equal(allFoodsLoaded(meal), true);
  const missing: MealLog = { ...meal, items: [...meal.items, { id: 9, food_id: 103, quantity: 50, unit: 'g' }] };
  assert.equal(allFoodsLoaded(missing), false);
});

test("editing a meal's amounts keeps its own slot and lists every item", () => {
  const rows = rowsFromMeal(meal).map((r) => (itemIdOf(r) === 8 ? { ...r, quantity: 120 } : r));
  assert.deepEqual(moveBody(meal.slot, rows), {
    slot: 'lunch',
    items: [
      { id: 7, quantity: 230 },
      { id: 8, quantity: 120 },
    ],
  });
});

test('a corrected food replaces every row of that food in the meal, not just the one edited', () => {
  const twice: MealLog = { ...meal, items: [...meal.items, { id: 9, food_id: 101, food: food(101, 'Chicken thigh'), quantity: 50, unit: 'g' }] };
  const fixed = { ...food(101, 'Chicken thigh'), id: 201, sodium: 10 };
  const rows = withCorrectedFood(rowsFromMeal(twice), 101, fixed);
  assert.deepEqual(
    rows.map((r) => [itemIdOf(r), r.food?.id]),
    [
      [7, 201],
      [8, 102],
      [9, 201],
    ]
  );
});
