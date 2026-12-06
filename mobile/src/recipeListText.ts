import { fmtNum } from './macros.ts';
import type { Recipe } from './types/api';

const unit = (r: Recipe) => (r.form === 'liquid' ? 'ml' : 'g');

// One decimal, no trailing ".0".
const oneDecimal = (n: number) => String(Math.round(n * 10) / 10);

// The Plan list's line under a recipe's title, for one serving:
// "392 kcal · 25P 40.1C 13.7F per 250 g serving"
export function recipeServingLine(r: Recipe): string {
  const f = r.serving_size / 100;
  const n = r.per_100;
  return `${fmtNum(n.calories * f)} kcal · ${oneDecimal(n.protein * f)}P ${oneDecimal(n.carbs * f)}C ${oneDecimal(n.fat * f)}F per ${fmtNum(r.serving_size)} ${unit(r)} serving`;
}
