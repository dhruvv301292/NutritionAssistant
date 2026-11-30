// Pure display rules for the Log a meal result card (layout B). Kept free of
// React so they can be unit tested with `npm test`.
import { foodPer100, per100ToPerServing, scale } from './nutritionMath.ts';
import type { BasisUnit, Candidate, Food, ItemResult, Nutrition, TrackedMacro } from './types/api';

export type ResultRow = {
  key: string;
  name: string;
  // null while the row is ambiguous or couldn't be matched at all.
  food: Food | null;
  // true for an unsaved AI food; saving values or logging turns it into a food.
  isDraft: boolean;
  // amount eaten, in the food's basis unit
  quantity: number;
  unit: BasisUnit;
  candidates?: Candidate[];
  errorKind?: string;
};

const r = (v: number) => Math.round(v);

const hasServing = (food: Food) => (food.serving_size ?? 0) > 0;

// Values shown on a food row: per serving when the food has a serving size
// (what the label says), otherwise per 100 g/ml.
function shownValues(food: Food): Nutrition {
  const per100 = foodPer100(food);
  return hasServing(food) ? per100ToPerServing(per100, food.serving_size!) : per100;
}

// "per 31g serving" or "per 100g" — what the row's numbers are per.
export function basisLabel(food: Food): string {
  return hasServing(food) ? `per ${r(food.serving_size!)}${food.unit} serving` : `per 100${food.unit}`;
}

// "124 kcal / serving" (or "400 kcal / 100g") — the tappable values chip.
export function valuesChipText(food: Food): string {
  const kcal = r(shownValues(food).calories);
  return hasServing(food) ? `${kcal} kcal / serving` : `${kcal} kcal / 100${food.unit}`;
}

export type MacroItem = { key: TrackedMacro; label: string; value: number };

// The macro line under a food (same basis as the values chip): P, C, F
// always; fiber and sodium only if tracked on Goals.
export function macroLine(food: Food, tracked: TrackedMacro[]): MacroItem[] {
  const v = shownValues(food);
  const items: MacroItem[] = [
    { key: 'protein', label: 'P', value: r(v.protein) },
    { key: 'carbs', label: 'C', value: r(v.carbs) },
    { key: 'fat', label: 'F', value: r(v.fat) },
  ];
  if (tracked.includes('fiber')) items.push({ key: 'fiber', label: 'Fb', value: r(v.fiber) });
  if (tracked.includes('sodium')) items.push({ key: 'sodium', label: 'Na', value: r(v.sodium) });
  return items;
}

export function amountChipText(row: ResultRow): string {
  if (row.errorKind === 'unit_conversion' && !(row.quantity > 0)) return 'set amount';
  return `${r(row.quantity)} ${row.unit}`;
}

export function mealTotal(rows: ResultRow[]): Nutrition {
  const total: Nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0 };
  for (const row of rows) {
    if (!row.food || !(row.quantity > 0)) continue;
    const n = scale(foodPer100(row.food), row.quantity);
    for (const k of Object.keys(total) as (keyof Nutrition)[]) total[k] += n[k];
  }
  return total;
}

export function canLog(rows: ResultRow[]): boolean {
  return rows.length > 0 && rows.every((row) => row.food !== null && row.quantity > 0);
}

let rowSeq = 0;

// Builds card rows from /chat/meal items. A matched food with a unit
// conversion error keeps its food (quantity 0) so the user can set the
// amount; ambiguous and unmatched items have no food yet.
export function rowsFromItems(items: ItemResult[]): ResultRow[] {
  return items.map((it) => {
    const food = it.matched_food ?? it.draft ?? null;
    const ambiguous = it.ambiguous && !food;
    return {
      key: `row-${++rowSeq}`,
      name: it.brand ? `${it.brand} ${it.food_name}`.trim() : it.food_name,
      food,
      isDraft: !it.matched_food && !!it.draft,
      quantity: it.quantity > 0 ? it.quantity : 0,
      unit: food ? food.unit : it.unit || 'g',
      candidates: ambiguous ? it.candidates : undefined,
      errorKind: it.error_kind,
    };
  });
}

export function pickCandidate(row: ResultRow, c: Candidate): ResultRow {
  return { ...row, food: c.food, isDraft: false, quantity: c.quantity, unit: c.unit, candidates: undefined, errorKind: undefined };
}
