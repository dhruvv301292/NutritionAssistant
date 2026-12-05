// Pure display rules for the Log a meal result card (layout B). Kept free of
// React so they can be unit tested with `npm test`.
import { foodPer100, isEverydayUnit, per100ToPerServing, scale, toBasis } from './nutritionMath.ts';
import type { BasisUnit, Candidate, CurrentItem, Food, ItemResult, MealChange, Nutrition, TrackedMacro } from './types/api';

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
  // The amount as the user said it ("20 oz"), when that was another
  // weight/volume unit; dropped once the amount is set by hand.
  said?: { quantity: number; unit: string };
};

const r = (v: number) => Math.round(v);

// A recipe's serving_size is its whole batch, not a label serving: its rows
// show per 100 g/ml.
const hasServing = (food: Food) => (food.serving_size ?? 0) > 0 && !food.is_recipe;

// The portion the amount editor can count in: servings for a food with a
// serving size, batches (fractions of the cooked batch) for a recipe.
export function portionOf(food: Food): { name: 'serving' | 'batch'; size: number } | null {
  const size = food.serving_size ?? 0;
  if (!(size > 0)) return null;
  return { name: food.is_recipe ? 'batch' : 'serving', size };
}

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

// "124 kcal" (per serving; or "400 kcal / 100g") — the tappable values chip.
export function valuesChipText(food: Food): string {
  const kcal = r(shownValues(food).calories);
  return hasServing(food) ? `${kcal} kcal` : `${kcal} kcal / 100${food.unit}`;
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
  const basis = `${r(row.quantity)} ${row.unit}`;
  return row.said ? `${saidText(row.said)} · ${basis}` : basis;
}

const FRACTIONS: [number, string][] = [[1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾']];

// Recipe portions read as fractions ("½ batch"); other amounts are plain numbers.
function saidNumber(q: number, unit: string): string {
  if (unit === 'batch') {
    const f = FRACTIONS.find(([v]) => Math.abs(q - v) <= 0.005);
    if (f) return f[1];
  }
  return String(Math.round(q * 100) / 100);
}

const saidText = (s: { quantity: number; unit: string }) => `${saidNumber(s.quantity, s.unit)} ${s.unit}`;

// Recipe foods can't have their values edited from a meal (edit the recipe).
export const RECIPE_VALUES_NOTICE = 'Edit it in Plan → Recipes';

// Keep "as said" only for another weight/volume unit than the food's own.
function saidAmount(quantity: number, unit: string, food: Food | null): ResultRow['said'] {
  const kept = unit === 'batch' ? !!food?.is_recipe : isEverydayUnit(unit);
  return food && unit !== food.unit && kept && quantity > 0 ? { quantity, unit } : undefined;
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
      said: it.quantity > 0 ? saidAmount(it.parsed_quantity, it.parsed_unit, food) : undefined,
    };
  });
}

export function pickCandidate(row: ResultRow, c: Candidate): ResultRow {
  return { ...row, food: c.food, isDraft: false, quantity: c.quantity, unit: c.unit, candidates: undefined, errorKind: undefined };
}

// What the edit AI sees of each row: ref (the row key), name, amount and
// the sizes it needs to reason about "2 scoops" or "the large bowl".
export function currentItems(rows: ResultRow[]): CurrentItem[] {
  return rows.map((r) => ({
    ref: r.key,
    name: r.food?.name ?? r.name,
    quantity: r.quantity,
    unit: r.unit,
    serving_size: r.food?.serving_size ?? null,
    piece_size: r.food?.piece_size ?? null,
  }));
}

// Applies an edit message: removes, then amount updates (converted to the
// row's g/ml here, not by the AI), then appends added foods. Rows the
// message didn't touch are returned as the same objects.
export function applyChanges(rows: ResultRow[], changes: MealChange[], added: ItemResult[]): ResultRow[] {
  const removed = new Set(changes.filter((c) => c.op === 'remove').map((c) => c.ref));
  const updates = new Map(changes.filter((c) => c.op === 'update').map((c) => [c.ref, c]));
  const kept = rows
    .filter((r) => !removed.has(r.key))
    .map((r) => {
      const u = updates.get(r.key);
      if (!u || !r.food || !(typeof u.quantity === 'number') || !u.unit) return r;
      // g and ml count as the same amount here: the AI may name either for
      // a soup or a shake, and failing would wipe a working amount.
      const unit = u.unit === 'g' || u.unit === 'ml' ? r.food.unit : u.unit;
      let q = toBasis(u.quantity, unit, r.food);
      // A volume of something stored by weight: the AI's gram estimate.
      if (q === null && r.food.unit === 'g' && (u.volume_in_g ?? 0) > 0) q = u.volume_in_g!;
      return q !== null && q > 0
        ? { ...r, quantity: q, errorKind: undefined, said: saidAmount(u.quantity, unit, r.food) }
        : { ...r, quantity: 0, errorKind: 'unit_conversion', said: undefined };
    });
  return [...kept, ...rowsFromItems(added)];
}
