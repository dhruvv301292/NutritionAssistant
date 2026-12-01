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

const GRAMS_PER_OUNCE = 28.3495;

// Amount in parse units (g/ml/oz/count/serving) -> the food's g or ml.
// Mirrors Go nutrition.ToBasis; null when it can't convert.
export function toBasis(quantity: number, unit: string, food: Food): number | null {
  switch (unit) {
    case 'g':
    case 'ml':
      return unit === food.unit ? quantity : null;
    case 'oz':
      return food.unit === 'g' ? quantity * GRAMS_PER_OUNCE : null;
    case 'count':
      return food.piece_size ? quantity * food.piece_size : null;
    case 'serving':
      return food.serving_size ? quantity * food.serving_size : null;
    default:
      return null;
  }
}
