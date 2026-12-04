// Pure rules for dragging a logged meal onto another slot of the same day
// and moving or copying it there. Kept free of React for `npm test`.
import { backdatedLoggedAt } from './dateUtils.ts';
import type { ResultRow } from './resultRows.ts';
import type { Food, MealLog, Slot } from './types/api';

// A slot section's position on screen (window coordinates).
export type SlotFrame = { slot: Slot; y: number; height: number };

// The slot whose section is under screen height y, if any.
export function slotAt(y: number, frames: SlotFrame[]): Slot | null {
  for (const f of frames) {
    if (y >= f.y && y < f.y + f.height) return f.slot;
  }
  return null;
}

const ITEM_KEY = 'item-';

// One row per logged item (with its food), for editing amounts in the
// Move / Copy box. The row key carries the meal item's id.
export function rowsFromMeal(meal: MealLog): ResultRow[] {
  return meal.items.flatMap((item) => {
    const food = item.food;
    if (!food) return [];
    return [
      {
        key: ITEM_KEY + item.id,
        name: food.brand ? `${food.brand} ${food.name}`.trim() : food.name,
        food,
        isDraft: false,
        quantity: item.quantity,
        unit: food.unit,
      },
    ];
  });
}

export function itemIdOf(row: ResultRow): number {
  return Number(row.key.slice(ITEM_KEY.length));
}

// PUT /meals/{id}: the new slot and every item with its amount.
export function moveBody(slot: Slot, rows: ResultRow[]): { slot: Slot; items: { id: number; quantity: number }[] } {
  return { slot, items: rows.map((r) => ({ id: itemIdOf(r), quantity: r.quantity })) };
}

// POST /meals items for a copy.
export function copyItems(rows: ResultRow[]): { food_id: number; quantity: number }[] {
  return rows.flatMap((r) => (r.food ? [{ food_id: r.food.id, quantity: r.quantity }] : []));
}

// A copy on a past day goes to that day (backdated); on today it's now.
export function copyLoggedAt(day: string, today: string): string | undefined {
  return day === today ? undefined : backdatedLoggedAt(day);
}

// Every item's food came back with the meal. If one didn't, the Move / Copy
// box can't show it, and saving would drop that item from the meal.
export function allFoodsLoaded(meal: MealLog): boolean {
  return meal.items.every((item) => !!item.food);
}

// After correcting a food's values: every row of that food in the meal
// switches to the corrected food (a food can appear twice in one meal).
export function withCorrectedFood(rows: ResultRow[], oldFoodId: number, food: Food): ResultRow[] {
  return rows.map((r) => (r.food?.id === oldFoodId ? { ...r, food, unit: food.unit } : r));
}
