// Display-only mirror of Go's recipes.Per100 for the recipe card; the
// backend recomputes everything on save.
import { foodPer100, scale } from './nutritionMath.ts';
import type { ResultRow } from './resultRows.ts';
import type { FoodForm, Nutrition, RecipeSaveRequest } from './types/api';

export type RecipeRow = ResultRow & {
  // cooked ÷ raw weight; null = the weight does not change.
  cookedYield: number | null;
  // The amount as the user said it, sent back on save.
  enteredQuantity?: number;
  enteredUnit?: string;
  fromLabel?: boolean;
  // A draft's values were changed on the card.
  edited?: boolean;
};

// Rows without a food or an amount count 0.
const counted = (row: RecipeRow) => !!row.food && row.quantity > 0;

// Finished batch weight/volume: what the user weighed after cooking when
// given (no cooking ratios then), else Σ quantity × cooked yield (g and ml
// 1:1).
export function recipeBatchSize(rows: RecipeRow[], cookedWeight: number | null = null): number {
  if (cookedWeight !== null && cookedWeight > 0) return cookedWeight;
  return rows.reduce((sum, row) => (counted(row) ? sum + row.quantity * (row.cookedYield ?? 1) : sum), 0);
}

// Nutrition per 100 g/ml of the finished batch.
export function recipePer100(rows: RecipeRow[], cookedWeight: number | null = null): Nutrition {
  const total: Nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0 };
  const size = recipeBatchSize(rows, cookedWeight);
  if (!(size > 0)) return total;
  for (const row of rows) {
    if (!counted(row)) continue;
    const n = scale(foodPer100(row.food!), row.quantity);
    for (const k of Object.keys(total) as (keyof Nutrition)[]) total[k] += n[k];
  }
  for (const k of Object.keys(total) as (keyof Nutrition)[]) total[k] = (total[k] * 100) / size;
  return total;
}

// "500 g → 375 g cooked ×0.75"; null when the row has no cooking ratio.
// "Ascent Whey Protein": brand then name, unless the name already includes
// the brand (labels and lookups often put it in both).
export function brandedName(food: { name: string; brand?: string | null }): string {
  const brand = food.brand?.trim();
  if (!brand || food.name.toLowerCase().includes(brand.toLowerCase())) return food.name;
  return `${brand} ${food.name}`;
}

export function ratioText(row: RecipeRow): string | null {
  const y = row.cookedYield;
  if (y === null) return null;
  return `${Math.round(row.quantity)} ${row.unit} → ${Math.round(row.quantity * y)} ${row.unit} cooked ×${Math.round(y * 100) / 100}`;
}

export function recipeSaveRequest(
  title: string,
  form: FoodForm,
  rows: RecipeRow[],
  servingSize: number | null = null,
  cookedWeight: number | null = null
): RecipeSaveRequest {
  return {
    title,
    form,
    serving_size: servingSize,
    cooked_weight: cookedWeight,
    ingredients: rows
      .filter((row) => row.food)
      .map((row) => ({
        food_id: row.isDraft ? null : row.food!.id,
        draft: row.isDraft ? row.food! : null,
        edited: row.edited ?? false,
        from_label: row.fromLabel ?? false,
        quantity: row.quantity,
        cooked_yield: row.cookedYield,
        entered_quantity: row.enteredQuantity ?? null,
        entered_unit: row.enteredUnit ?? null,
      })),
  };
}
