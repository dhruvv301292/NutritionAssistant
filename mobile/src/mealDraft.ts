// One meal on the Log a meal sheet: the messages that built it and its
// single card. Kept free of React so the reply rules can be unit tested.
import { applyChanges, rowsFromItems, type ResultRow } from './resultRows.ts';
import type { ItemResult, MealChange, Slot } from './types/api';

// What the user sent for a meal: text (typed or dictated), or a label photo
// with the amount line that went with it.
export type MealMessage = { kind: 'text'; text: string } | { kind: 'photo'; uri: string; amount: string };

export type MealDraft = {
  messages: MealMessage[];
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

// Adds new rows (from a label photo) to a meal, starting its card if
// needed. A meal logged while the request was in flight is left alone.
export function appendRows(meal: MealDraft, items: ItemResult[]): MealDraft {
  if (meal.saved) return meal;
  return { ...meal, started: true, rows: [...meal.rows, ...rowsFromItems(items)] };
}

// Takes back the last message of meal `index` after its request failed;
// a meal left with no messages and no card is removed.
export function dropLastMessage(meals: MealDraft[], index: number): MealDraft[] {
  return meals.flatMap((m, i) => {
    if (i !== index) return [m];
    const messages = m.messages.slice(0, -1);
    return messages.length === 0 && !m.started ? [] : [{ ...m, messages }];
  });
}

// Removes a row from meal `index`; removing its last row removes the whole
// meal (card and the messages that built it).
export function removeRow(meals: MealDraft[], index: number, key: string): MealDraft[] {
  return meals.flatMap((m, i) => {
    if (i !== index) return [m];
    const rows = m.rows.filter((r) => r.key !== key);
    return rows.length === 0 ? [] : [{ ...m, rows }];
  });
}
