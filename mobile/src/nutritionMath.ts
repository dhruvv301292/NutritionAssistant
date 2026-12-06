// Display-only mirrors of the Go nutrition math (backend/internal/nutrition).
// The backend is the source of truth for anything saved; these keep the
// result card and editors live while the user types.
import type { Food, Nutrition } from './types/api';

const KEYS = ['calories', 'protein', 'carbs', 'fat', 'fiber', 'sodium'] as const;

function mapNutrition(src: Nutrition, f: (v: number) => number): Nutrition {
  const out = { ...src };
  for (const k of KEYS) out[k] = f(src[k]);
  return out;
}

// Nutrition for `amount` g/ml of a food with per-100 values.
export function scale(per100: Nutrition, amount: number): Nutrition {
  return mapNutrition(per100, (v) => (v * amount) / 100);
}

// Label values for one serving -> per 100. Null when the serving size is
// not positive (Save must stay disabled).
export function perServingToPer100(perServing: Nutrition, servingSize: number): Nutrition | null {
  if (!(servingSize > 0)) return null;
  return mapNutrition(perServing, (v) => (v * 100) / servingSize);
}

export function per100ToPerServing(per100: Nutrition, servingSize: number): Nutrition {
  return mapNutrition(per100, (v) => (v * servingSize) / 100);
}

export function foodPer100(food: Food): Nutrition {
  return {
    calories: food.calories,
    protein: food.protein,
    carbs: food.carbs,
    fat: food.fat,
    fiber: food.fiber,
    sodium: food.sodium,
  };
}

// Everyday units, as one of them in the food's basis unit (US measures).
// "oz" is fluid ounces for liquids and weight for solids.
const GRAMS_PER: Record<string, number> = { g: 1, kg: 1000, oz: 28.3495, lb: 453.592 };
const ML_PER: Record<string, number> = { ml: 1, l: 1000, oz: 29.5735, tsp: 4.92892, tbsp: 14.7868, cup: 236.588 };

// Weight/volume units (not count or serving) a user may say an amount in.
export function isEverydayUnit(unit: string): boolean {
  return unit in GRAMS_PER || unit in ML_PER;
}

// Amount in parse units -> the food's g or ml. Mirrors Go
// nutrition.ToBasis; null when it can't convert.
export function toBasis(quantity: number, unit: string, food: Food): number | null {
  if (unit === 'count') return food.piece_size ? quantity * food.piece_size : null;
  // batch (recipes only) is a share of the whole cooked batch; a recipe's
  // serving_size is its chosen serving.
  if (unit === 'batch') return food.is_recipe && food.batch_size ? quantity * food.batch_size : null;
  if (unit === 'serving') return food.serving_size ? quantity * food.serving_size : null;
  const per = (food.unit === 'ml' ? ML_PER : GRAMS_PER)[unit];
  return per ? quantity * per : null;
}
