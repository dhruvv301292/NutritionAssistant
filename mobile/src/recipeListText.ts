import type { Recipe } from './types/api';

export type ServingMacro = { key: 'protein' | 'carbs' | 'fat'; letter: string; amount: number };

// One serving of a recipe for the Plan list, in whole numbers: kcal, then
// protein, carbs and fat (shown as "25P 40C 14F" with coloured letters).
export function recipeServing(r: Recipe): { calories: number; macros: ServingMacro[] } {
  const f = r.serving_size / 100;
  const n = r.per_100;
  return {
    calories: Math.round(n.calories * f),
    macros: [
      { key: 'protein', letter: 'P', amount: Math.round(n.protein * f) },
      { key: 'carbs', letter: 'C', amount: Math.round(n.carbs * f) },
      { key: 'fat', letter: 'F', amount: Math.round(n.fat * f) },
    ],
  };
}
