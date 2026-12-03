// Usual-food checkboxes in Log a meal: a food is ticked while it's on the
// meal card (however it got there); ticking adds it at its usual amount,
// unticking removes it.
import type { ResultRow } from './resultRows.ts';
import type { MealLog, Slot, Suggestion } from './types/api';

let seq = 0;

export function isSuggested(rows: ResultRow[], foodId: number): boolean {
  return rows.some((r) => r.food?.id === foodId);
}

export function toggleSuggestion(rows: ResultRow[], s: Suggestion): ResultRow[] {
  if (isSuggested(rows, s.food.id)) return rows.filter((r) => r.food?.id !== s.food.id);
  return [
    ...rows,
    { key: `usual-${s.food.id}-${++seq}`, name: s.food.name, food: s.food, isDraft: false, quantity: s.quantity, unit: s.unit },
  ];
}

// Usual foods are shown at most two to a row.
export function inPairs<T>(xs: T[]): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < xs.length; i += 2) rows.push(xs.slice(i, i + 2));
  return rows;
}

export type LoggedLine = { title: string; foods: string; calories: number };

// Meals already logged in this slot (so the user doesn't log them twice):
// the title (or the food, for an untitled single item), the foods in it
// when that adds anything, and the calories.
export function loggedInSlot(meals: MealLog[], slot: Slot): LoggedLine[] {
  return meals
    .filter((m) => m.slot === slot)
    .map((m) => {
      const names = m.items.map((i) => i.food?.name ?? `food #${i.food_id}`);
      const calories = Math.round(m.items.reduce((s, i) => s + (i.nutrition?.calories ?? 0), 0));
      const title = m.title || names.join(', ');
      const foods = m.title && names.length > 1 ? names.join(', ') : '';
      return { title, foods, calories };
    });
}
