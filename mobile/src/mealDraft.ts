// One meal on the Log a meal sheet: the messages that built it and its
// single card. Kept free of React so the reply rules can be unit tested.
import { applyChanges, type ResultRow } from './resultRows.ts';
import type { ItemResult, MealChange, Slot } from './types/api';

export type MealDraft = {
  messages: string[];
  rows: ResultRow[];
  // true once the first reply arrived and the card should show
  started: boolean;
  saved: boolean;
  saving: boolean;
  // Slot the meal was actually logged under, captured at save time.
  savedSlot: Slot | null;
};

// Applies an edit reply to its meal. A meal that was logged while the
// reply was in flight is left alone: the logged card must show what was
// saved.
export function applyEditReply(meal: MealDraft, changes: MealChange[], added: ItemResult[]): MealDraft {
  if (meal.saved) return meal;
  return { ...meal, rows: applyChanges(meal.rows, changes, added) };
}
