// Pure display rules for the Log a meal result card (layout B). Kept free of
// React so they can be unit tested with `npm test`.
import { foodPer100, scale } from './nutritionMath.ts';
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

// "400 kcal · P80 C10 F5 /100g" — P/C/F always; fiber/sodium only if tracked.
export function valuesChipText(food: Food, tracked: TrackedMacro[]): string {
  const parts = [`P${r(food.protein)}`, `C${r(food.carbs)}`, `F${r(food.fat)}`];
  if (tracked.includes('fiber')) parts.push(`Fb${r(food.fiber)}`);
  if (tracked.includes('sodium')) parts.push(`Na${r(food.sodium)}`);
  return `${r(food.calories)} kcal · ${parts.join(' ')} /100${food.unit}`;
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
