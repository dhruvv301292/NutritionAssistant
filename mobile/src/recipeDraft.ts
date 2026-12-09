// The Add/Edit recipe sheet's rules: the one follow-up question, card rows
// from a draft or a saved recipe, and when Save is allowed. Free of React
// for tests.
import { isEverydayUnit } from './nutritionMath.ts';
import { pickCandidate } from './resultRows.ts';
import { recipeBatchSize, type RecipeRow } from './recipeCard.ts';
import type { Candidate, DraftIngredient, DraftLabel, DraftRequest, Food, FoodForm, Recipe, RecipeDraft } from './types/api';

// A question waiting for its answer: the prompt (and labels) it was about.
export type PendingQuestion = { original: string; labels: DraftLabel[]; question: string };

// `asked`: a question was already shown for this recipe; it is never asked twice.
export type QuestionFlow = { pending: PendingQuestion | null; asked: boolean };

export const NEW_FLOW: QuestionFlow = { pending: null, asked: false };

// The request for what the user just sent. An answer to the pending
// question is joined to the original prompt and keeps its labels.
export function draftRequest(flow: QuestionFlow, text: string, labels: DraftLabel[], hasCard: boolean): DraftRequest {
  const p = flow.pending;
  if (p) {
    return { text: text ? `${p.original}\n${text}` : p.original, skip_questions: true, labels: [...p.labels, ...labels] };
  }
  return { text, skip_questions: flow.asked || hasCard, labels };
}

// Skip: build the card from the original prompt with best guesses.
export function skipRequest(p: PendingQuestion): DraftRequest {
  return { text: p.original, skip_questions: true, labels: p.labels };
}

// The flow after a successful reply to `req`.
export function afterReply(flow: QuestionFlow, req: DraftRequest, res: RecipeDraft): QuestionFlow {
  if (res.question && !req.skip_questions) {
    return { pending: { original: req.text, labels: req.labels ?? [], question: res.question }, asked: true };
  }
  return { pending: null, asked: flow.asked };
}

// serving: the serving field's text once the user has edited it; null (or
// absent) follows defaultServing as the rows and form change.
// serving / cooked are the fields' text as typed (null = not set).
export type RecipeCardState = { title: string; form: FoodForm; rows: RecipeRow[]; serving?: string | null; cooked?: string | null };

// What the batch weighed after cooking: a positive number typed in the
// field, else null (the batch is estimated from the cooking ratios).
export function cookedWeightValue(card: RecipeCardState): number | null {
  const t = card.cooked?.trim() ?? '';
  const v = Number(t);
  return t !== '' && Number.isFinite(v) && v > 0 ? v : null;
}

// A recipe's serving when the user hasn't chosen one (mirrors Go's
// recipes.DefaultServingSize): the whole batch for a drink, 100 g for a solid.
export function defaultServing(form: FoodForm, batchSize: number): number {
  return form === 'liquid' ? batchSize : 100;
}

// The serving the card shows and saves: the user's number (0 when the
// text isn't a number), else the default for its form and batch.
export function servingValue(card: RecipeCardState): number {
  if (card.serving == null) return defaultServing(card.form, recipeBatchSize(card.rows, cookedWeightValue(card)));
  const v = Number(card.serving.trim());
  return card.serving.trim() !== '' && Number.isFinite(v) ? v : 0;
}

let rowSeq = 0;
const nextKey = () => `recipe-row-${++rowSeq}`;

// "1 lb" next to the grams, only for another weight/volume unit than the
// food's own (same rule as the meal card).
function said(quantity: number | null, unit: string | null, food: Food | null): RecipeRow['said'] {
  return food && quantity && quantity > 0 && unit && unit !== food.unit && isEverydayUnit(unit) ? { quantity, unit } : undefined;
}

export function rowsFromDraft(ings: DraftIngredient[]): RecipeRow[] {
  return ings.map((it) => {
    const food = it.food ?? it.draft ?? null;
    return {
      key: nextKey(),
      name: it.brand ? `${it.brand} ${it.name}`.trim() : it.name,
      food,
      isDraft: !it.food && !!it.draft,
      quantity: it.quantity > 0 ? it.quantity : 0,
      unit: food ? food.unit : it.unit || 'g',
      candidates: food ? undefined : it.candidates,
      errorKind: it.error_kind,
      said: it.quantity > 0 ? said(it.entered_quantity, it.entered_unit, food) : undefined,
      cookedYield: it.cooked_yield,
      enteredQuantity: it.entered_quantity,
      enteredUnit: it.entered_unit,
      fromLabel: it.from_label,
    };
  });
}

// A saved recipe's card. A serving equal to the default (within rounding)
// keeps following it; any other is the user's.
export function cardFromRecipe(recipe: Recipe): RecipeCardState {
  const rows = rowsFromRecipe(recipe);
  const saved = recipe.serving_size;
  const cooked = recipe.cooked_weight ?? null;
  const follows = !(saved > 0) || Math.abs(saved - defaultServing(recipe.form, recipeBatchSize(rows, cooked))) < 0.5;
  return {
    title: recipe.title,
    form: recipe.form,
    rows,
    serving: follows ? null : String(Math.round(saved * 10) / 10),
    cooked: cooked ? String(Math.round(cooked * 10) / 10) : null,
  };
}

export function rowsFromRecipe(recipe: Recipe): RecipeRow[] {
  return recipe.ingredients.map((it) => ({
    key: nextKey(),
    name: it.food.brand ? `${it.food.brand} ${it.food.name}` : it.food.name,
    food: it.food,
    isDraft: false,
    quantity: it.quantity,
    unit: it.food.unit,
    said: said(it.entered_quantity, it.entered_unit, it.food),
    cookedYield: it.cooked_yield,
    enteredQuantity: it.entered_quantity ?? undefined,
    enteredUnit: it.entered_unit ?? undefined,
  }));
}

// An amount set by hand replaces what was said, so both go.
export function setRowQuantity(row: RecipeRow, quantity: number): RecipeRow {
  return { ...row, quantity, errorKind: undefined, said: undefined, enteredQuantity: undefined, enteredUnit: undefined };
}

export function pickRecipeCandidate(row: RecipeRow, c: Candidate): RecipeRow {
  return { ...row, ...pickCandidate(row, c) };
}

// Adds a draft's rows to the card (starting it from the AI's title and form).
export function appendDraft(card: RecipeCardState | null, res: RecipeDraft): RecipeCardState {
  const rows = rowsFromDraft(res.ingredients ?? []);
  const cooked = res.cooked_weight ? String(Math.round(res.cooked_weight * 10) / 10) : null;
  if (!card) return { title: res.title ?? '', form: res.form ?? 'solid', rows, cooked };
  return { ...card, title: card.title.trim() ? card.title : res.title ?? '', rows: [...card.rows, ...rows], cooked: cooked ?? card.cooked };
}

// recipeSaveRequest drops food-less rows, so Save waits until every row
// has a food and an amount, and (when given) the serving is above 0.
export function canSaveRecipe(title: string, rows: RecipeRow[], serving?: number): boolean {
  if (serving !== undefined && !(serving > 0)) return false;
  return title.trim() !== '' && rows.length > 0 && rows.every((r) => r.food !== null && r.quantity > 0);
}

// "Batch ≈ 990 g cooked"; "cooked" only when something on a solid card cooks.
// A weighed batch is exact: "Batch = 1100 g".
export function batchText(size: number, form: FoodForm, cooks: boolean, weighed = false): string {
  if (weighed) return `Batch = ${Math.round(size)} ${form === 'liquid' ? 'ml' : 'g'}`;
  return form === 'liquid' ? `Batch ≈ ${Math.round(size)} ml` : `Batch ≈ ${Math.round(size)} g${cooks ? ' cooked' : ''}`;
}

// The message of a JSON error body ({"error": "..."}), else the fallback.
export function serverMessage(e: unknown, fallback: string): string {
  if (!(e instanceof Error)) return fallback;
  try {
    const body = JSON.parse(e.message);
    return typeof body?.error === 'string' && body.error ? body.error : fallback;
  } catch {
    return fallback;
  }
}
