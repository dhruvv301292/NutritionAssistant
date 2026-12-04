// Display rules for a cooked version of a raw food (backend: a personal food
// whose values are the raw label / cooked_yield). Free of React for tests.
import type { Food } from './types/api';

export const MIN_YIELD = 0.2;
export const MAX_YIELD = 5;

export function isCookedVersion(food: Food): boolean {
  return food.cooked_from_food_id != null && food.cooked_yield != null;
}

const ratioText = (v: number) => String(Math.round(v * 100) / 100);

// "from your raw label · ratio 0.75 ✎" — the tappable line under a cooked row.
export function cookedLine(food: Food): string {
  return `from your raw label · ratio ${ratioText(food.cooked_yield ?? 0)} ✎`;
}

// A typed ratio (cooked weight ÷ raw weight), or null if it isn't a number
// in the accepted range.
export function parseYield(text: string): number | null {
  if (!/^\s*\d*\.?\d+\s*$/.test(text)) return null;
  const v = Number(text);
  return v >= MIN_YIELD && v <= MAX_YIELD ? v : null;
}
