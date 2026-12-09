export type FoodForm = 'solid' | 'liquid';
export type BasisUnit = 'g' | 'ml';

// Nutrient values are per 100 g (solid) or per 100 ml (liquid).
// owner_user_id is set only on a user's own food.
export type Food = {
  id: number;
  name: string;
  brand?: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sodium: number;
  form: FoodForm;
  unit: BasisUnit;
  unitquantity: number;
  serving_size?: number;
  piece_size?: number;
  // A saved recipe: batch_size is its whole cooked batch and serving_size
  // the recipe's serving.
  is_recipe?: boolean;
  batch_size?: number;
  source: 'llm' | 'usda' | 'fatsecret' | 'user';
  owner_user_id?: number;
  based_on_food_id?: number;
  // Set on a cooked version: the raw food and cooked weight ÷ raw weight.
  cooked_from_food_id?: number;
  cooked_yield?: number;
  // On a draft: the page its values came from, 'label', or absent (an AI
  // estimate). See lookupSource.ts.
  lookup_source?: string;
};

export type Nutrition = {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
  sodium: number;
};

// One option for an ambiguous item, with the amount already converted.
export type Candidate = {
  food: Food;
  quantity: number;
  unit: BasisUnit;
  nutrition?: Nutrition;
  error?: string;
};

// quantity/unit are in the food's basis (g or ml); parsed_* is what the
// user said. matched_food = saved food, draft = unsaved AI food,
// candidates = ambiguous.
export type ItemResult = {
  food_name: string;
  brand?: string;
  quantity: number;
  unit: BasisUnit | '';
  parsed_quantity: number;
  parsed_unit: string;
  matched_food?: Food;
  draft?: Food;
  nutrition?: Nutrition;
  ambiguous: boolean;
  candidates?: Candidate[];
  error?: string;
  error_kind?: 'unit_conversion' | 'not_found' | 'lookup_failed';
};

export type CalculateResponse = {
  items: ItemResult[];
  total: Nutrition;
};

export type ParsedItem = {
  name: string;
  quantity: number;
  unit: string;
  preparation: string | null;
  brand: string | null;
};

// A row already on the meal card, sent with an edit message.
export type CurrentItem = {
  ref: string;
  name: string;
  quantity: number;
  unit: BasisUnit;
  serving_size: number | null;
  piece_size: number | null;
};

// One edit from /chat/meal: add (parsed item fields), update (ref +
// quantity + unit in parse units) or remove (ref). Adds come back matched
// in result.items.
export type MealChange = {
  op: 'add' | 'update' | 'remove';
  ref?: string;
  name?: string;
  quantity?: number;
  unit?: string;
  // The AI's weight estimate for a volume (used for foods stored by weight).
  volume_in_g?: number | null;
  preparation?: string | null;
  brand?: string | null;
};

export type ChatMealResponse = {
  parsed: ParsedItem[];
  changes?: MealChange[];
  result: CalculateResponse;
  needs_clarification: boolean;
};

export type LogItem = {
  id: number;
  food_id: number;
  food?: Food;
  quantity: number;
  unit: string;
  nutrition?: Nutrition;
};

export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export type MealLog = {
  id: number;
  user_id: number;
  logged_at: string;
  // Added to a past day after the fact: no time of day is shown.
  backdated?: boolean;
  slot: Slot;
  title?: string;
  items: LogItem[];
};

export type DailySummary = {
  date: string;
  total: Nutrition;
  meals: MealLog[];
};

export type TrackedMacro = 'protein' | 'carbs' | 'fat' | 'fiber' | 'sodium';

export type Goals = {
  user_id: number;
  calorie_goal: number;
  protein_goal: number;
  carb_goal: number;
  fat_goal: number;
  fiber_goal: number;
  sodium_goal: number;
  tracked_macros: TrackedMacro[];
};

export type User = {
  id: number;
  email: string;
  name: string;
  created_at: string;
};

// A usual food offered in Log a meal (GET /meals/suggestions).
export type Suggestion = { food: Food; quantity: number; unit: BasisUnit };

export type SuggestionsResponse = {
  eligible: boolean;
  slots: Record<Slot, Suggestion[]>;
};

// Recipes (backend/internal/recipes). Per-100 values are per 100 g (solid)
// or 100 ml (liquid) of the finished batch.
export type RecipeIngredient = {
  food: Food;
  quantity: number;
  cooked_yield: number | null;
  entered_quantity: number | null;
  entered_unit: string | null;
};

export type Recipe = {
  id: number;
  title: string;
  form: FoodForm;
  food_id: number;
  ingredients: RecipeIngredient[];
  batch_size: number;
  // The serving in effect, g or ml (the user's, else the default).
  serving_size: number;
  per_100: Nutrition;
  // The finished batch as weighed after cooking (g or ml); null = estimated
  // from the cooking ratios.
  cooked_weight: number | null;
};

// One card row from POST /recipes/draft. quantity/unit are in the food's
// basis (g or ml); entered_* is what the user said. cooked_yield null means
// the weight does not change.
export type DraftIngredient = {
  name: string;
  brand?: string;
  food?: Food;
  draft?: Food;
  candidates?: Candidate[];
  quantity: number;
  unit: BasisUnit | '';
  cooked_yield: number | null;
  entered_quantity: number;
  entered_unit: string;
  nutrition?: Nutrition;
  error_kind?: 'unit_conversion' | 'not_found' | 'lookup_failed';
  from_label: boolean;
};

// Either a follow-up question (the rest empty) or the card.
export type RecipeDraft = {
  question?: string;
  title?: string;
  form?: FoodForm;
  ingredients?: DraftIngredient[];
  batch_size: number;
  // The default serving for the card's form and batch.
  serving_size?: number;
  per_100: Nutrition;
  // Set when the user said what the batch weighed after cooking.
  cooked_weight?: number | null;
};

// A label photo's values, named by the user, sent with a draft request.
export type DraftLabel = { label: string; values: Food };

export type DraftRequest = {
  text: string;
  skip_questions?: boolean;
  labels?: DraftLabel[];
};

// Exactly one of food_id or draft. edited / from_label say a draft's values
// are the user's own.
export type RecipeSaveIngredient = {
  food_id: number | null;
  draft: Food | null;
  edited: boolean;
  from_label: boolean;
  quantity: number;
  cooked_yield: number | null;
  entered_quantity: number | null;
  entered_unit: string | null;
};

// serving_size (g or ml) null = the default (100 g solid, the batch for a drink).
export type RecipeSaveRequest = {
  title: string;
  form: FoodForm;
  serving_size: number | null;
  // The batch as weighed after cooking; null = estimate from cooking ratios.
  cooked_weight: number | null;
  ingredients: RecipeSaveIngredient[];
};

// POST /recipes/label: a label photo read as an unsaved ingredient food.
export type RecipeLabelResponse = { food: Food; label: unknown };
