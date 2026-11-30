# Log a meal redesign: per-100 foods and personal food versions

Date: 2026-11-29
Status: draft, awaiting approval (builder-check questions answered)

## Why

The current Log a meal result (a chat reply with an "I need a bit more
info" form for unknown foods) doesn't feel user-friendly. The user wants to
hold a product's box next to the app and check the numbers. That needs:

- every food shown on one comparable basis: **per 100 g for solids, per
  100 ml for liquids**, never "per count";
- a compact, editable result card (reference: a competitor screen with one
  row per food, quantity and value chips, and a delete button);
- the ability to keep **their own version** of a food when they disagree
  with the shared numbers, without affecting anyone else.

## Goals

1. After describing a meal, the user sees one result card listing every
   food with its amount (g or ml) and its kcal + macros per 100 g / 100 ml.
2. The user can edit, per food, before logging:
   - the amount eaten (this meal only);
   - the nutrition values, typed **per serving** as printed on a label,
     shown converted to per 100.
3. Editing a food's values gives the user one personal copy of that food.
   From then on, logging that food uses their copy.
4. Breakfast / lunch / dinner / snacks selection stays.
5. Foods are classified solid or liquid; liquids use ml end to end.

## Non-goals

- Editing or adding foods on a meal after it has been logged (the existing
  `PUT /meals/{id}` stays unused by the UI).
- Multiple versions of a food per user, or version history.
- Keeping past days' totals stable when a user edits their copy. **Decided:
  past days change with the edit** (totals stay computed live from `foods`).
- Photo logging, a "Guide" button, or the reference app's mic orb.
- The web frontend (`frontend/`). It already doesn't send auth and is out
  of scope; it may break further.

## Anti-goals

- A user's edits changing another user's numbers or history.
- Saving AI numbers the user rejected as a shared food.
- Any display of nutrition "per count" or "per piece".

## Current state (what exists)

- `foods(id, name, brand, calories, protein, carbs, fat, fiber, sodium,
  unit, unit_quantity, grams_per_unit, created_at)`; `unit` is `grams`
  (per 100) or `count`. Unique index on `(brand, name)` (NULL brands are
  not actually deduplicated). Trigram (`pg_trgm`) search on name/brand.
- `meal_logs` / `meal_log_items(food_id, quantity, unit)`; items cascade on
  meal delete. Daily totals are computed live by scaling `foods` values.
- Matcher (`internal/meals/matcher.go`): local trigram search, branded
  two-stage search with LLM brand verification, ambiguity detection, then
  external fallback (USDA, FatSecret) returned as an *unconfirmed* food.
  Total misses return "no matching food found" and the app offers
  "Suggest values with AI" (`POST /foods/estimate`).
- AI parse schema allows units `grams | ounces | count` only.
- `POST /chat/meal` is **not** behind auth today.
- **Data:** `foods`, `meal_logs`, `meal_log_items` were wiped on
  2026-11-29 (CSV backup at `~/Desktop/nutrichat-backup-2026-11-29/`).
  `users` and `user_goals` were kept and must not be touched.

## Approaches considered

**A. Extend `foods` with ownership columns (chosen).** Personal copies are
rows in `foods` with an owner. `meal_log_items.food_id` keeps pointing at
one table, so the daily summary barely changes, and a unique index
enforces one copy per user per food.

**B. Separate `user_foods` table.** Cleaner separation on paper, but meal
items would need a two-table reference (two nullable FKs plus a check),
and the matcher and summary would search and join both. More code, more
failure modes, no gain.

**Dropped:** storing per-serving values as the canonical numbers, or
keeping `count` as a display unit. Both break the per-100 comparison goal.

The user picked **A**.

## Decisions

### Data model (`foods`)

New / changed columns:

| column | meaning |
|---|---|
| `form` | `solid` or `liquid`, not null. Sets the basis: solids per 100 g, liquids per 100 ml. Set by the AI or external source; the user can flip it in the values editor (that counts as an edit). |
| `unit` | becomes `g` or `ml` only; `unit_quantity` is always 100. All nutrient values are per 100 of `unit`. |
| `serving_size` | nullable, in `unit` (g or ml): the label's serving, e.g. 31. Used to convert per-serving entry and to offer "servings" as a quantity. |
| `piece_size` | nullable, in `unit`: size of one piece (one egg ≈ 50 g, one can = 330 ml). Replaces `grams_per_unit`. Used to convert "2 eggs" / "a can". |
| `source` | `llm`, `usda`, `fatsecret`, or `user`. |
| `owner_user_id` | null for shared foods; set for a user's personal food. FK to `users`. |
| `based_on_food_id` | for a personal copy, the shared food it was copied from; null otherwise. FK to `foods`. |

Rules:

- **Shared foods** (`owner_user_id` null) come from `llm`, `usda` or
  `fatsecret` and are never edited by users.
- **One copy per user per shared food:** unique on
  `(owner_user_id, based_on_food_id)` where `based_on_food_id` is not null.
- **User-only foods:** if the food was new (AI estimate, never saved) and
  the user edited the values before logging, save **only** a personal row
  (`source = user`, `based_on_food_id` null). The rejected AI values are
  not saved anywhere. Unique per user on `(owner_user_id, brand, name)`.
- If the user edits values of a food they already own, update that row in
  place. Past days that used it change too (decided).
- Shared-food uniqueness stays on `(brand, name)` among shared rows; fix
  NULL-brand duplicates (`NULLS NOT DISTINCT`, Postgres 17 supports it).

Since the tables are empty, this is a plain schema migration with no data
backfill.

### Units and conversion

- Parse units become `g`, `ml`, `oz`, `count`, `serving`. The AI converts
  cups, tbsp, etc. to g or ml itself (as it does for grams today).
- Each logged item stores its quantity in the food's basis unit (g or ml),
  converted at log time:
  - `g` / `ml` matching the food's form: as is;
  - `oz` → g (28.3495), solids only;
  - `count` → `quantity × piece_size`;
  - `serving` → `quantity × serving_size`;
  - anything else (e.g. ml for a solid with no density): an error on that
    item, surfaced as a row the user must fix (edit amount in g).
- Nutrition for an item = per-100 values × quantity / 100.

### Lookup order (matcher)

For each parsed item, with the signed-in user known:

1. The user's own foods (personal copies and user-only foods), by the same
   trigram / branded rules as today.
2. Shared foods, **hiding any shared food the user has a copy of** (the copy
   wins).
3. AI estimate, generated automatically (no "Suggest with AI" button). It
   also returns `form`, `serving_size` and `piece_size`. Result is a draft.
   (USDA/FatSecret clients exist but are not wired in today, per
   `cmd/api/main.go`; their `source` values stay reserved.)
4. Ambiguous local matches return candidates, shown as a "pick one" row.

`POST /chat/meal` moves behind auth so step 1 knows the user.

### Saving on Log (and on "Save" in the values editor)

Per item at log time:

| situation | what's saved |
|---|---|
| existing food, values not edited | nothing new; item points at it |
| draft (external or AI), not edited | new **shared** food (`source` = its origin) |
| draft, values edited | new **user-only** food; draft discarded |
| shared food, values edited | create the user's copy (or update it if one exists) |
| user's own food, values edited | update it in place |

Item quantity edits never change any food.

### Result screen (mobile, Log a meal sheet)

Approved mockup (layout **B**):

```
[Breakfast] [Lunch] [Dinner] [Snacks]        ← slot pills, kept
                    ┌ a scoop of whey and a diet coke ┐   ← user bubble
┌─────────────────────────────────────────────┐
│ 120 kcal                                    │  ← meal total
│ (P 24g) (C 3g) (F 2g)                       │  ← tracked macros
│ Whey Protein                                │
│ (30 g ✎) (400 kcal · P80 C10 F5 /100g ✎) (−)│
│ Diet Coke                                   │
│ (330 ml ✎) (0 kcal · P0 C0 F0 /100ml ✎)  (−)│
│ [            Log to dinner             ]    │
└─────────────────────────────────────────────┘
```

- The **−** button: red "−" on a dark-red circle with a red outline.
  Removes the food from this meal only (before logging).
- No "AI estimate" / "your version" labels.
- **Per-food chips and the values editor always show kcal, protein, carbs
  and fat**, plus fiber and sodium only if tracked on Goals (decided), so a
  label can always be checked. The **meal-total chips** under the total
  keep following Goals, as today.
- **Quantity editor** (tap the amount chip): amount field with a
  `g`/`ml` ↔ `servings` toggle (servings shown only when `serving_size` is
  known; "1 serving = 31 g"). Done. Affects this meal only.
- **Values editor** (tap the values chip): a **g / ml switch** (the food's
  `form`; switching only relabels the basis, numbers are not converted),
  serving size (g or ml) plus calories, protein, carbs, fat (and
  fiber/sodium if tracked) **per serving**, a live "= 387 kcal · P77 C10 F5 per 100 g" line, and a
  **Save** button. Save applies the saving rules above immediately (not
  deferred to Log), then the row shows the new per-100 values.
- Ambiguous item: the row shows the candidate names as tappable chips;
  picking one resolves the row.
- Item with a conversion error: the amount chip shows in red; editing the
  amount in g/ml fixes it. Log is disabled while any row is unresolved.
- Dark theme, existing tokens (`mobile/src/theme.ts`), Inter Tight.

### Elsewhere in the app

- Meal cards (Today / History) and the breakdown sheet keep working off
  `meal_log_items` × `foods`; quantities display as g or ml.
- `EstimateFoodForm` and the "I need a bit more info" flow are removed.

## Constraints

- Mobile is Expo SDK 57 / React Native (see `mobile/AGENTS.md`). Changes
  are JS-only plus the backend, so they ship via `eas update` + Render
  redeploy; no new native build is needed unless a native dependency is
  added.
- Go backend uses chi, pgx, `pg_trgm`. Keep nutrition math in Go (CLAUDE.md
  rule: the LLM never does nutrition math). Per-serving → per-100
  conversion for display may be mirrored on the client, but Go is the
  source of truth when saving.
- Do not touch `users` or `user_goals` data.
- Unit tests for conversion (count/serving/oz/ml), saving rules, and
  matcher precedence (copy hides shared), in the style of existing
  `matcher_test.go` / `units_test.go`.

## Calls made while writing this up (check these)

- Saving values on a draft creates the user-only food immediately; removing
  that row with − afterwards does not delete the saved food.
- The values editor's Save is disabled until something changes, so opening
  it to look never creates a copy.
- If `serving_size` is unknown, the values editor pre-fills serving size
  with 100 (g or ml), so entering per-100 values directly also works.
- A personal copy keeps the shared food's name and brand (not editable in
  this iteration).

## Left to the builder

- Migration mechanics (the repo has no migrations folder; schema lives in
  Supabase). Recommend checking in a SQL file under `backend/migrations/`.
- Exact endpoint shapes (e.g. `PUT /foods/{id}/mine` vs. a field on log),
  as long as Save takes effect immediately and Log applies the table above.
- Whether the response of `/chat/meal` returns drafts inline or as
  temporary IDs.
- How trigram search filters by owner (query shape, indexes).
- Exact copy for errors and the empty state.
