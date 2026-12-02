// Usual-food checkboxes in Log a meal: a food is ticked while it's on the
// meal card (however it got there); ticking adds it at its usual amount,
// unticking removes it.
import type { ResultRow } from './resultRows.ts';
import type { Suggestion } from './types/api';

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
