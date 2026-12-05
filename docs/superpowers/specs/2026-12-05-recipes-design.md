# Recipes — design

Status: draft for approval (2026-12-05). Size: a project (DB migration,
backend recipe service + endpoints, AI recipe parsing, app sheet, card,
list and tab rename).

## Why

The user cooks the same dishes at home regularly (chicken + rice bowls,
pasta, protein lattes, soups). Logging each one ingredient by ingredient is
tedious, and the cooked dish weighs a different amount than its raw
ingredients: chicken loses water, rice and pasta gain it. A saved recipe,
built once from raw ingredients, lets the user log a portion in one line
("350g chicken rice bowl", "half the chicken rice bowl", "1.5 cups lentil
soup") with nutrition that accounts for those weight changes.

## Goals

- Create a recipe from a free-text (or voice / label photo) prompt, review
  it as a recipe card, give it a title, and save it to the user's own list.
- The card lists each ingredient with its amount, its cooking weight change
  (cooked ÷ raw ratio) where it has one, and its macros for the full amount
  used; then the batch's cooked weight (or volume) and the totals per 100 g
  (or 100 ml) after cooking.
- Log a recipe from the normal Log a meal prompt by naming it, with the
  amount as grams, ml / cups (liquid recipes), or a share of the batch.
- See saved recipes in a list, open one, edit it, delete it.

## Non-goals

- Weight change of sauces, reductions, or anything other than per-ingredient
  ratios (the user: "lets not worry about change in weight in things like
  sauces right now").
- Weighing or measuring the cooked batch.
- Servings per recipe ("1 serving of chili").
- Sharing recipes between users.
- Cups / ml for solid recipes.

## Anti-goals

- The LLM does no nutrition math: it parses ingredients and may suggest a
  ratio number; Go computes every total.
- A recipe must never appear in another user's search or meals.
- Editing a recipe must not change any other user's data.

## Approaches

- **A (chosen): `recipes` + `recipe_ingredients` tables, plus one linked
  personal food per recipe** holding its cooked per-100 values. Logging a
  recipe matches that food like any other, so meal saving, daily totals,
  meal cards and the edit-meal box are unchanged. This is the same pattern
  as cooked versions (`cooked_from_food_id`).
- B: meal items point straight at a recipe. Every place that totals
  nutrition (Go calculator, summaries, app meal math, edit box) would need
  to learn recipes. Rejected: most code touched.
- C: a recipe is just a food, no recipes table. Rejected: the user asked for
  a separate recipes table, and the ingredient list and ratios would have
  nowhere to live for editing.
- Ingredients as a JSON column on `recipes` instead of `recipe_ingredients`:
  rejected (user agreed): no foreign keys, and "which recipes use this food"
  becomes a scan of every recipe.

## Decided

### Data (migration — a prod DB change, run only after the user confirms)

- `recipes`: `id`, `user_id` (FK users, not null), `title` (text, not
  blank), `form` ('solid' | 'liquid'), `food_id` (FK foods, unique, not
  null: the linked food), `created_at`, `updated_at`.
  Unique per user on `lower(title)`.
- `recipe_ingredients`: `id`, `recipe_id` (FK recipes, ON DELETE CASCADE),
  `food_id` (FK foods), `quantity` (numeric > 0, in the food's own unit:
  g for solids, ml for liquids), `cooked_yield` (numeric, null = weight
  doesn't change; else within the existing 0.2–5.0 bounds), `position`
  (display order), plus `entered_quantity` / `entered_unit` (what the user
  said: "2" / "count", "1" / "tbsp") so the card reads "2 eggs" on reopen.
  *(builder-check call)*
- Index on `recipe_ingredients(food_id)` for "recipes using this food".
- `foods` gains `is_recipe boolean not null default false`, true only on
  linked recipe foods. Recipe foods are excluded from
  `foods_user_only_raw_key`, so a recipe titled "Protein latte" can coexist
  with an older personal food of that name (search then offers both, via the
  normal ambiguity flow). *(builder-check call)*
- The `users` and `user_goals` tables are not touched.

### The linked food

- A personal food (`owner_user_id` = user, `source 'user'`), name = recipe
  title, no brand, form = recipe form, unit g (solid) or ml (liquid).
- Its per-100 values = recipe totals ÷ batch size × 100, every nutrient.
- `serving_size` = batch size (cooked grams or ml), so "batch" amounts
  convert (see Logging).
- Recomputed (write-time sync, like cooked versions) whenever the recipe is
  saved or edited, and whenever one of its ingredient foods' values change
  for this user (personal food edited, cooked raw label edited).
- When the user later corrects a global ingredient and gets a personal copy
  (`UpsertCopy`), their recipes using the global food are repointed to the
  copy and resynced, so recipes and meals use the same numbers.
  *(builder-check call)*
- Past meals that used the recipe follow the new numbers, as meals already
  do for corrected foods (user chose this as the simpler option). Saving a
  changed dish as a new recipe keeps old numbers.
- Excluded from the cooked-version path: "350g cooked chicken rice bowl"
  must not try to create a cooked version of a recipe food.
- Its values can only change through the recipe: `SaveValues` rejects a
  recipe food like it rejects a cooked version, and the app's macros chip
  on a recipe row opens the recipe instead. *(builder-check call)*
- Renaming the recipe renames the linked food.
- Recipes cannot contain recipes in this version: recipe foods are filtered
  out of ingredient matching. *(builder-check call)*

### Batch size and totals (Go)

- Each ingredient's macros = its food's per-100 values × quantity / 100
  (the raw / as-sold amount).
- Solid recipe: batch weight = Σ quantity × (cooked_yield or 1). Example:
  500 g chicken × 0.75 + 200 g dry rice × 3.0 + 15 g oil = 990 g.
- ml ingredients in a solid recipe count 1 ml = 1 g. *(builder-check call)*
- Liquid recipe: batch volume = Σ quantity × (cooked_yield or 1), treating
  solid ingredients' grams as ml (density ~1). Good enough for soups; a
  scoop of protein powder adds a little volume, which is accepted.
- Recipe form: the AI suggests solid or liquid from the prompt (latte, soup,
  smoothie → liquid); the card lets the user switch it.

### Which ingredients get a ratio

- The AI recipe parse marks each ingredient `cooks: true|false` (raw meat,
  dry rice, dry pasta, dried beans/lentils, raw vegetables cooked down →
  true; oil, sauces, spices, milk, protein powder → false).
- An ingredient given as already cooked ("300g cooked rice") or matched to
  the user's cooked version gets no ratio: its amount is already the cooked
  weight. *(builder-check call)*
- For `cooks: true`: the ratio of the user's own cooked version of that food
  if they have one, else the existing defaults table
  (`DefaultCookedYield`: rice 3.0, ground chicken 0.75), else the existing
  AI yield estimator; outside 0.2–5.0 or on error → null (no change), and
  the user can set it. The recipe keeps its own copy of the ratio; later
  changes to the cooked version don't flow into recipes.
  *(builder-check call)*
- Every ratio is editable on the card (✎, cooked ÷ raw, same editor and
  bounds as cooked versions); the user can also clear it to "no change".

### Ingredient foods (global vs personal)

Ingredients are matched exactly like meal items (own foods first, labels,
USDA / AI lookups), then saved with these rules:

- **New branded ingredient** (draft with a brand, not yet in the DB): saved
  as a **global** food, with the user's edited values if they edited it.
- **Existing global branded food the user edits**: a personal copy for the
  user (today's `UpsertCopy`); the global food is unchanged.
- **Unbranded**: unedited → global (today's `CreateShared`); edited →
  personal (today's behavior).
- These rules apply to recipe ingredients. Meal logging keeps today's rules
  (builder: do not change `SaveValues` behavior for meals).
- When an edit creates a personal copy, the recipe ingredient points at the
  copy.
- The recipe prompt nudges brands: placeholder text such as
  "e.g. 500g Kirkland ground chicken, 200g Lundberg jasmine rice, 1 tbsp
  olive oil — brands help". The AI keeps brands it hears.

### Logging a recipe

- Log a meal unchanged; "350g chicken rice bowl" finds the linked food by
  title via the normal search (own foods first).
- Grams on a solid recipe and ml / cups on a liquid recipe use the existing
  unit conversions.
- Share of the batch ("half the chicken rice bowl", "a third of the soup"):
  the parser emits unit `batch` with a fraction quantity (0.5, 0.333);
  `nutrition.ToBasis` (and the app's mirror `nutritionMath.toBasis`) treat
  `batch` like `serving` (× serving_size). The meal card shows
  "½ batch · 495 g".
- `batch` is valid only on recipe foods; on any other food it is a unit
  mismatch (the card's existing "set amount" path). `serving` on a recipe
  food is also a mismatch, so "1 serving of chili" never silently logs the
  whole batch. *(builder-check call)*

### Endpoints

- `POST /recipes/label {image_base64, media_type}`: reads one label photo,
  returns its values and any product name (no amount needed, nothing
  saved).
- `POST /recipes/draft {text, skip_questions, labels:[{label, values}]}`: parse → if questions are needed and not
  skipped, returns `{question}` only → else match ingredients → ratios →
  returns the card: ingredients (food or draft, quantity, cooked_yield, macros),
  suggested title, form, batch size, per-100 totals. Nothing saved.
- `POST /recipes {title, form, ingredients:[{food_id | draft, quantity,
  cooked_yield, edited}]}` → saves ingredient foods (rules above), the
  recipe, its ingredients and its linked food in one transaction.
- `GET /recipes` (list: id, title, form, batch size, per-100 kcal and
  macros), `GET /recipes/{id}` (full card), `PUT /recipes/{id}` (same body
  as POST; replaces ingredients), `DELETE /recipes/{id}`.
- All scoped to the caller; another user's recipe → 404.
- Totals are recomputed in Go on every read of the card (cheap), so the
  card always matches the linked food.

### App

- **Tab rename:** "Goals" → "Plan" (tab label, screen title; target icon
  stays). Goals section unchanged at the top.
- **Recipes list** under the goals: each row shows title, per-100 kcal and
  P/C/F, and batch size ("990 g batch"). Empty state: one line inviting the
  first recipe. Tap → opens the recipe in the sheet for editing.
- **Floating "Add recipe" button** on the Plan screen (bottom, above the tab
  bar, styled like the Today input buttons).
- **Add recipe sheet:** modelled on Log a meal — text / voice / label photo
  input (several label photos at once, each labelled; see "Label photos"), a skeleton while it works, then the recipe card.
- **Recipe card:** title field (prefilled with the AI's suggestion);
  ingredient rows: name (+ brand), amount (editable, like the meal card),
  "500 g → 375 g cooked ×0.75 ✎" when it has a ratio (nothing extra when it
  doesn't), macros for the full amount (editable values like the meal card);
  solid / liquid switch; footer: "Batch ≈ 990 g cooked" (or ml) and
  "Per 100 g cooked: …". Save recipe button. Further prompts in the sheet
  add ingredients to the card.
- Delete: from the open recipe, with an in-sheet confirmation.

### Label photos (recipes)

The user asked to attach several nutrition-label photos at once and label
each, so the app knows which photo belongs to which ingredient.

- The photo button in the Add recipe sheet picks **several photos at once**
  from the library (`allowsMultipleSelection`, up to 8), or takes them one by
  one with the camera; more can be added before sending. Before building,
  check the Expo v57 image-picker docs and that the installed native module
  supports multi-select without a new native build; if it needs one, stop
  and ask the user (new EAS builds need their OK).
- Each photo shows as a thumbnail with a **label field** under it, e.g.
  "Kirkland ground chicken". Each photo is read as soon as it is attached
  (existing label reader, one request per photo, in parallel; a spinner on
  the thumbnail while it reads). If the label shows a product name, the
  field is prefilled with it; the user can change it. A photo cannot be
  sent with an empty label field.
- On send, the prompt text plus each photo's label and read values go to
  `POST /recipes/draft`. The recipe parse is told the labels and assigns
  each label to the matching ingredient in the prompt ("500g ground chicken"
  ↔ "Kirkland ground chicken"); that ingredient uses the label's values
  instead of a lookup and gets no brand question.
- A labelled photo the prompt doesn't mention becomes its own ingredient,
  named by its label, with its amount asked in the follow-up question.
- A photo whose label can't be read shows an error on its thumbnail and can
  be removed or retaken; it doesn't block the rest.
- Label-photo ingredients follow the ingredient rules as user-entered values
  *(my call)*: with a brand (from the label field or the photo) → global
  food; without one → personal food (as label photos are saved today).
- Log a meal's single-photo flow is unchanged.

### Follow-up questions (recipes only)

The user asked that recipe creation may ask follow-ups to confirm brands
and quantities when the prompt leaves them out. Log a meal is unchanged
for now (the user: "lets not do this for log a meal yet").

- **Questions first** (user chose, after weighing it against card-first):
  the app reads the prompt; if anything is missing it asks before building
  the card, e.g. "Which brand of ground chicken? And how much rice?". Why:
  each ingredient is then looked up once with the right brand (branded
  lookups can take several seconds each), a recipe is set up once and
  logged for weeks so accuracy beats speed, and it is simpler to build
  (no answers applied as edits to an existing card). A complete prompt
  gets no questions and goes straight to the card.
- The AI recipe parse flags per ingredient `quantity_missing` (no amount in
  the prompt) and `brand_question` (a packaged product where brand changes
  the numbers: protein powder, bars, yogurt, packaged ground meat, pasta,
  bread, milk alternatives; never produce, plain rice, oil, spices, eggs).
  Flagged items become one short combined question from the backend; no
  lookups run yet.
- The user answers through the sheet's normal input (text or voice), in
  free form ("Kirkland, and 200 g of rice"). The answer is joined to the
  original prompt and parsed again; questions are asked at most once per
  recipe, so the second parse builds the card even if something is still
  missing (best guesses fill the gaps).
- The user can skip ("just use your best guess" or a Skip button); the card
  is then built with best guesses.
- After the card exists, further prompts change it like today's Log a meal
  follow-ups (add an ingredient, change an amount).
- The saved recipe keeps no question state.

## Constraints

- Deploy order: migration (after the user confirms) → backend push → wait
  for Render → app OTA (runtime 1.1.0; no native build expected).
- DB tests only against `postgres:///nutrichat_dev?host=/tmp`; never prod.
- Do not touch `users` / `user_goals`.
- Read the Expo v57 docs before writing Expo code (mobile/AGENTS.md).

## Left to the builder

- Exact AI prompt / schema for the recipe parse (extend the meal parser or a
  sibling tool), including `cooks` and `form`.
- SQL for the linked-food sync and for "recipes using food X".
- Whether the recipe card is a new component or a variant of
  MealResultCard (reuse its row editors where possible).
- Deleting a recipe: the linked food stays (past meals keep working) and
  remains a normal personal food in search — or is hidden; pick the simpler
  that keeps past meals intact.
