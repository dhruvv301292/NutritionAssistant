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

// Usual foods sit at most two to a row, and only when both fit at full
// width (names are never cut short). Takes each chip's natural width and
// the row width; returns the chips' indexes per row.
export function packRows(widths: number[], rowWidth: number, gap: number): number[][] {
  const rows: number[][] = [];
  for (let i = 0; i < widths.length; i++) {
    const last = rows[rows.length - 1];
    if (last && last.length === 1 && widths[last[0]] + gap + widths[i] <= rowWidth) last.push(i);
    else rows.push([i]);
  }
  return rows;
}

export type LoggedLine = { title: string; calories: number };

// Meals already logged in this slot (so the user doesn't log them twice):
// the title (or the foods, when untitled) and the calories.
export function loggedInSlot(meals: MealLog[], slot: Slot): LoggedLine[] {
  return meals
    .filter((m) => m.slot === slot)
    .map((m) => {
      const names = m.items.map((i) => i.food?.name ?? `food #${i.food_id}`);
      const calories = Math.round(m.items.reduce((s, i) => s + (i.nutrition?.calories ?? 0), 0));
      return { title: m.title || names.join(', '), calories };
    });
}
