import { fmtNum } from './macros.ts';
import type { Recipe } from './types/api';

const unit = (r: Recipe) => (r.form === 'liquid' ? 'ml' : 'g');

// One decimal, no trailing ".0".
const oneDecimal = (n: number) => String(Math.round(n * 10) / 10);

// "Chicken rice bowl · 990 g batch"
export function recipeBatchLine(r: Recipe): string {
  return `${r.title} · ${fmtNum(r.batch_size)} ${unit(r)} batch`;
}

// "157 kcal · 10P 16C 5.5F per 100 g"
export function recipePer100Line(r: Recipe): string {
  const n = r.per_100;
  return `${fmtNum(n.calories)} kcal · ${oneDecimal(n.protein)}P ${oneDecimal(n.carbs)}C ${oneDecimal(n.fat)}F per 100 ${unit(r)}`;
}
