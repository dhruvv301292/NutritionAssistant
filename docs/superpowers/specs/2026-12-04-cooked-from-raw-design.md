# Cooked weight from raw nutrition — design

Status: draft for approval (2026-12-04). Size: a project (DB migration,
backend matching + food writes, app rows).

## Why

The user has nutrition facts for food as sold (a raw 1 lb ground chicken
pack, dry rice) but weighs it after cooking. Chicken loses water (150 g
cooked ≈ 200 g raw); rice gains it (300 g cooked ≈ 100 g dry). Logging the
cooked weight against raw facts is wrong by 25–200%. Both foods are cooked
in batches (the whole chicken pack; 1–2 cups rice in double the water) and
eaten over several meals.

## Goals

- Typing a cooked weight of a food the user has her own raw label for
  ("150g cooked ground chicken") uses that label, scaled by a raw→cooked
  ratio.
- The ratio is a **typical** value for now (the user does not weigh whole
  cooked batches yet). Fixed defaults: **rice 3.0, ground chicken 0.75**;
  any other food gets an AI-suggested typical ratio. The user can change a
  food's ratio later (when she has real cooked weights) and every meal
  using it updates.
- Correcting the raw label also updates the cooked version and its meals.

## Non-goals

- Home-cooked vs restaurant detection (user: "forget about it for now").
- Per-batch tracking (weighing raw and cooked batch each time).
- Cooked versions of shared/USDA foods the user has never entered or
  corrected: unchanged — today's "cooked" lookup (USDA cooked entry / AI
  estimate) stays.

## Anti-goals

- The LLM never does the conversion math: it may only *suggest* a ratio
  number; Go computes nutrition.
- A plain "150g ground chicken" (no "cooked") must never pick the cooked
  version.

## Approaches

- **A. Ratio on the raw food + "weighed cooked" flag per logged item.** One
  food; but `meal_log_items` changes and every place that totals nutrition
  (backend calculator, summaries, app meal cards, Edit box) must learn the
  flag. Rejected: most code touched, most places to get wrong.
- **B. Linked cooked version as its own food (chosen by the user).** A
  personal food "Ground Chicken (cooked)" linked to the raw one, storing the
  ratio; its per-100 g values = raw per-100 g ÷ ratio. Meals use it like any
  food, so nutrition math, meal cards and the Edit box are unchanged.
  Cost: one extra food row and keeping it in sync.
- Dropped: better AI/USDA "cooked" lookups only — ignores the user's labels.

## Decided

### Data

- `foods` gains `cooked_from_food_id integer REFERENCES foods(id)` and
  `cooked_yield numeric(6,3) CHECK (cooked_yield > 0)`; both set or both
  null. `cooked_yield` = cooked weight ÷ raw weight (chicken 0.75, rice 3.0).
- A cooked version is a personal food: `owner_user_id` = the user,
  `based_on_food_id` null, `source 'user'`, `form 'solid'`, unit `g`, no
  piece/serving size (the raw label's serving doesn't apply cooked).
  Name: `<raw name> (cooked)`, same brand.
- Unique index: one cooked version per `(owner_user_id, cooked_from_food_id)`.
- Its per-100 g nutrients = raw per-100 g ÷ `cooked_yield` (every nutrient,
  calories through sodium). Stored, recomputed on every write that changes
  the raw food or the ratio (write-time sync, so reads and the existing
  calculator need nothing new).
- Migration is a prod DB change: run only after the user confirms. Never
  touch `users` / `user_goals`.

### Logging "cooked X"

1. The parser already splits name and preparation ("ground chicken",
   "cooked"). The cooked path applies when preparation is one of the cooked
   words the USDA client already knows (`cooked, roasted, boiled, grilled,
   baked, braised, steamed, fried, broiled, poached`).
2. Search the **bare name** (without the preparation) with the usual
   search. If the chosen food is the user's own (`owner_user_id` = user),
   is not itself a cooked version, and its name doesn't contain a cooked
   word → it's the raw food.
3. Follow the link: the user's food with `cooked_from_food_id = raw.id`.
   Found → match it. Not found → create it (ratio from the defaults table,
   else the AI suggestion), then match it. Creation is idempotent (unique
   index, `ON CONFLICT`), so a meal that's never saved leaves at most one
   harmless row.
4. Any other case (no own food found, ambiguous, branded item) → today's
   behavior exactly (search with "cooked " prefixed, USDA/AI fallback).
- Cooked versions are **excluded from plain name search** (and from the
  branded search): they are reached only through the link.

### Defaults table (Go)

- Case-insensitive whole-word match on the raw food's name: contains
  "rice" → 3.0; contains "ground chicken" → 0.75. First match wins;
  ground chicken checked first.
- Otherwise ask the AI for a typical cooked÷raw weight ratio (tool-use,
  number only), accepted only within 0.2–5.0; outside or on error → no
  cooked version, fall back to today's behavior for that item.

### App

- A matched cooked version shows like any food, plus a line under it:
  `from your raw label · ratio 0.75 ✎`. Tapping opens a small number editor
  (cooked ÷ raw, with a one-line hint "cooked weight ÷ raw weight").
  Saving it recomputes the cooked version; the row's numbers update.
- The same ratio line appears for cooked-version rows in the Edit meal box.
- The macros chip on a cooked-version row edits the **raw label** (titled
  so, values per raw serving); saving recomputes the cooked version. Its
  own values are never edited directly.
- Endpoint for the ratio: `PUT /foods/{id}/cooked-yield {cooked_yield}` on
  the user's own cooked version (404/403 otherwise; 400 outside 0.2–5.0).

## Constraints

- Deploy order: migration (after confirmation) → backend push → wait for
  Render → app OTA (runtime 1.1.0; no native build needed).
- DB tests only against `postgres:///nutrichat_dev?host=/tmp`.

## Left to the builder

- Exact SQL for the sync (single UPDATE from the raw row is fine).
- How the cooked-version name avoids `foods_user_only_key` collisions with
  an existing user-only food of the same name (e.g. exclude cooked versions
  from that index, or reuse that food only if it is already linked).
- Prompt wording for the ratio suggestion.
- Where the ratio editor lives in code (new small sheet vs reuse of the
  quantity editor).
