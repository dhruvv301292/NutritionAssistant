# Log a Meal Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store every food per 100 g / 100 ml with an owner, let a user keep one personal copy of a food, and replace the Log a meal chat result with an editable per-food card.

**Architecture:** `foods` gains `form`, `serving_size`, `piece_size`, `source`, `owner_user_id`, `based_on_food_id`; values are always per 100 of `g` or `ml`. The Go matcher becomes user-aware (own foods first, shared foods hidden when the user has a copy) and returns quantities already converted to g/ml. A new `PUT /foods/values` endpoint applies the saving rules; `POST /meals` takes resolved `food_id`s or unsaved drafts. The mobile sheet renders a result card (layout B) with a quantity editor and a per-serving values editor.

**Tech Stack:** Go 1.2x, chi, pgx v5, Postgres 17 (Supabase, `pg_trgm`), Anthropic Go SDK; Expo SDK 57 / React Native / TypeScript.

**Spec:** `docs/superpowers/specs/2026-11-29-meal-logging-redesign-design.md`

## Global Constraints

- Nutrient values on every `foods` row are per 100 of `unit`; `unit` ∈ {`g`, `ml`}; `unit_quantity` = 100.
- `form` ∈ {`solid`, `liquid`}; solid ⇒ `g`, liquid ⇒ `ml`.
- `source` ∈ {`llm`, `usda`, `fatsecret`, `user`}. Only `llm` and `user` are produced in this plan.
- At most one personal copy per (user, shared food); a personal copy keeps the shared food's name and brand.
- Rejected (edited) AI drafts are never saved as shared foods.
- Editing an owned food updates it in place; past days change with it.
- The LLM never does nutrition math; Go is the source of truth for saved values and totals.
- Ounces → grams: `28.3495`.
- Do not modify data in `users` or `user_goals`.
- Mobile: dark theme tokens in `mobile/src/theme.ts`; JS-only (no new native dependency).
- The − button: red "−" glyph (`#ff453a`) on dark-red fill (`#3a0d0d`) with a 1.5 pt `#ff453a` outline.
- Per-food chips and the values editor always show kcal, protein, carbs, fat, plus fiber/sodium only if tracked; meal-total chips follow Goals.
- Values editor button copy: `Save`. No "AI estimate"/"your version" labels.

## Review Focus

1. A user with a personal copy searches a near-name (typo) of that food — expect only the copy, never both copy and shared row. → test in Task 3 (`TestSearchHidesSharedWhenUserHasCopy`, SQL check) and Task 5.
2. "2 eggs" for a food with no `piece_size`, or "250 ml" of a solid — expect that row flagged with a conversion error, other rows unaffected, Log disabled. → Task 2 `TestToBasis_*` errors, Task 5 `TestMatcher_ConversionErrorIsPerItem`, Task 10 UI.
3. Saving values twice for the same shared food — expect one copy updated, not two rows. → Task 4 `TestSaveValues_SecondSaveUpdatesCopy`.
4. Serving size 0 or blank in the values editor — expect Save disabled client-side and 400 server-side, never a divide-by-zero. → Task 4 `TestSaveValues_RejectsZeroServing`, Task 9.
5. Logging a meal that references another user's personal food ID — expect 400, nothing saved. → Task 6 `TestSave_RejectsForeignFood`.

---

## File map

Backend (`backend/`):
- Create `migrations/2026-11-29-foods-ownership.sql` — schema change.
- Modify `internal/nutrition/models.go`, `units.go`, `calculator.go`, `units_test.go` — new Food fields, `ToBasis`, `PerServingToPer100`.
- Modify `internal/foods/repository.go` — owner-aware queries, new insert/update.
- Modify `internal/foods/service.go`; create `internal/foods/values.go`, `internal/foods/values_test.go` — saving rules.
- Modify `internal/ai/client.go`, `internal/ai/models.go`, `cmd/api/main.go` — parse units, per-100 estimate.
- Modify `internal/meals/matcher.go`, `models.go`, `service.go`, `matcher_test.go`; create `internal/meals/save_test.go`.
- Modify `internal/api/handlers.go`, `cmd/api/main.go` — routes.

Mobile (`mobile/src/`):
- Modify `types/api.ts`, `api/client.ts`.
- Create `components/MealResultCard.tsx`, `components/MinusButton.tsx`, `components/QuantityEditorSheet.tsx`, `components/ValuesEditorSheet.tsx`, `nutritionMath.ts`.
- Modify `components/LogMealSheet.tsx`, `components/MealsBySlot.tsx`; delete `components/EstimateFoodForm.tsx`.

---

### Task 1: Schema migration

**Files:**
- Create: `backend/migrations/2026-11-29-foods-ownership.sql`

**Interfaces:**
- Produces: `foods` columns `form text not null`, `unit text not null check (unit in ('g','ml'))`, `unit_quantity numeric not null default 100 check (unit_quantity = 100)`, `serving_size numeric null check (>0)`, `piece_size numeric null check (>0)`, `source text not null check (source in ('llm','usda','fatsecret','user'))`, `owner_user_id int null references users(id) on delete cascade`, `based_on_food_id int null references foods(id) on delete cascade`; `grams_per_unit` dropped. Indexes:
  - `foods_shared_brand_name_key` unique `(brand, name) NULLS NOT DISTINCT` where `owner_user_id is null`
  - `foods_user_copy_key` unique `(owner_user_id, based_on_food_id)` where `based_on_food_id is not null`
  - `foods_user_only_key` unique `(owner_user_id, brand, name) NULLS NOT DISTINCT` where `owner_user_id is not null and based_on_food_id is null`
  - `foods_name_trgm_idx` gin `(name gin_trgm_ops)` (keep existing brand trgm index)
  - check: `owner_user_id is not null or based_on_food_id is null` (only personal rows have a base)
  - check: `(form = 'solid') = (unit = 'g')`

- [ ] **Step 1: Write the migration** — one transaction; drop `foods_brand_name_key`; `alter table foods` adds/drops per above (tables are empty, so `not null` without defaults is fine except `unit_quantity default 100`). `meal_log_items.unit` gets `check (unit in ('g','ml'))`.
- [ ] **Step 2: Confirm tables are still empty before applying**

Run: `psql "$DATABASE_URL" -At -c "select count(*) from public.foods; select count(*) from public.meal_log_items"`
Expected: `0` and `0`. If not 0 (the old app logged something), stop and ask the user before truncating again.
- [ ] **Step 3: Apply** — `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f backend/migrations/2026-11-29-foods-ownership.sql`. Expected: `COMMIT`.
- [ ] **Step 4: Verify constraints** — insert two shared rows with `brand null, name 'Egg'` inside `begin; ... rollback;`. Expected: second insert fails with `foods_shared_brand_name_key`.
- [ ] **Step 5: Commit** — `git add backend/migrations && git commit -m "feat(db): per-100 foods with owner, source and personal copies"`

### Task 2: Nutrition model and unit conversion

**Files:**
- Modify: `backend/internal/nutrition/models.go`, `units.go`, `calculator.go`
- Test: `backend/internal/nutrition/units_test.go` (replace `ConvertToGrams` tests)

**Interfaces:**
- Produces:
  - `type Food struct { ID int; Name string; Brand *string; Calories, Protein, Carbs, Fat, Fiber, Sodium float64; Form string; Unit string; UnitQuantity float64; ServingSize *float64; PieceSize *float64; Source string; OwnerUserID *int; BasedOnFoodID *int }` — JSON tags: `form`, `unit`, `unitquantity`, `serving_size`, `piece_size`, `source`, `owner_user_id`, `based_on_food_id` (pointer fields `omitempty`). `GramsPerUnit` removed.
  - `const (UnitG = "g"; UnitML = "ml"; FormSolid = "solid"; FormLiquid = "liquid")`
  - `func UnitForForm(form string) string`
  - `func ToBasis(quantity float64, unit string, food Food) (float64, error)` — parsed unit ∈ {`g`,`ml`,`oz`,`count`,`serving`} → amount in `food.Unit`.
  - `var ErrUnitMismatch, ErrNoPieceSize, ErrNoServingSize, ErrUnknownUnit error`
  - `func PerServingToPer100(perServing Nutrition, servingSize float64) (Nutrition, error)` — errors if `servingSize <= 0`.
  - `CalculateNutrition(food Food, quantity float64, unit string) (Nutrition, error)` keeps its signature, now via `ToBasis`.

- [ ] **Step 1: Write failing tests** in `units_test.go`:

```go
func solid() Food  { return Food{Form: FormSolid, Unit: UnitG, UnitQuantity: 100} }
func liquid() Food { return Food{Form: FormLiquid, Unit: UnitML, UnitQuantity: 100} }
func f64(v float64) *float64 { return &v }

func TestToBasis_GramsForSolid(t *testing.T)    { /* ToBasis(230,"g",solid()) == 230 */ }
func TestToBasis_MLForLiquid(t *testing.T)      { /* ToBasis(330,"ml",liquid()) == 330 */ }
func TestToBasis_OuncesForSolid(t *testing.T)   { /* ToBasis(8,"oz",solid()) == 8*28.3495 */ }
func TestToBasis_OuncesForLiquidErrors(t *testing.T) { /* errors.Is(err, ErrUnitMismatch) */ }
func TestToBasis_MLForSolidErrors(t *testing.T) { /* errors.Is(err, ErrUnitMismatch) */ }
func TestToBasis_CountUsesPieceSize(t *testing.T) { /* f:=solid(); f.PieceSize=f64(50); ToBasis(2,"count",f)==100 */ }
func TestToBasis_CountWithoutPieceSizeErrors(t *testing.T) { /* errors.Is(err, ErrNoPieceSize) */ }
func TestToBasis_ServingUsesServingSize(t *testing.T) { /* f.ServingSize=f64(31); ToBasis(1.5,"serving",f)==46.5 */ }
func TestToBasis_ServingWithoutSizeErrors(t *testing.T) { /* errors.Is(err, ErrNoServingSize) */ }
func TestToBasis_UnknownUnitErrors(t *testing.T) { /* ToBasis(1,"cups",solid()) → ErrUnknownUnit */ }
func TestPerServingToPer100(t *testing.T) {
	got, _ := PerServingToPer100(Nutrition{Calories: 120, Protein: 24, Carbs: 3, Fat: 1.5}, 31)
	// got.Calories ≈ 387.0968 (within 1e-3), got.Protein ≈ 77.4194
}
func TestPerServingToPer100_RejectsZero(t *testing.T) { /* servingSize 0 → error */ }
func TestCalculateNutrition_Per100(t *testing.T) {
	f := solid(); f.Calories = 400; f.Protein = 80
	n, _ := CalculateNutrition(f, 30, "g") // n.Calories == 120, n.Protein == 24
}
```

- [ ] **Step 2: Run** `cd backend && go test ./internal/nutrition/` — Expected: FAIL (undefined `ToBasis`, fields).
- [ ] **Step 3: Implement** per Interfaces; delete `ConvertToGrams` and `gramsPerOunce` usage outside `ToBasis`. Fix compile errors in other packages only enough to build (`fooddata`, `foods`, `meals` references to `GramsPerUnit` → `PieceSize`); behavior changes there come in later tasks.
- [ ] **Step 4: Run** `go test ./internal/nutrition/ && go build ./...` — Expected: PASS, build OK.
- [ ] **Step 5: Commit** — `feat(nutrition): per-100 g/ml basis with count and serving conversion`

### Task 3: Owner-aware food repository

**Files:**
- Modify: `backend/internal/foods/repository.go`

**Interfaces:**
- Consumes: Task 2 `nutrition.Food`.
- Produces (all scan/return the full new column set):
  - `SearchWithScore(ctx, userID int, query string) ([]ScoredFood, error)`
  - `SearchBranded(ctx, userID int, brand, productName string) ([]ScoredFood, error)`
  - `GetByID(ctx, id int) (nutrition.Food, error)` (unchanged signature)
  - `InsertShared(ctx, f nutrition.Food) (nutrition.Food, error)` — `owner_user_id` null; `ON CONFLICT` on `foods_shared_brand_name_key` returns the existing row.
  - `UpsertCopy(ctx, userID, baseFoodID int, v Values) (nutrition.Food, error)` — copies name/brand from base; `ON CONFLICT (owner_user_id, based_on_food_id)` updates values.
  - `InsertUserOnly(ctx, userID int, name string, brand *string, v Values) (nutrition.Food, error)` — `ON CONFLICT` on `foods_user_only_key` updates values.
  - `UpdateOwned(ctx, userID, foodID int, v Values) (nutrition.Food, error)` — `WHERE id=$ AND owner_user_id=$`; 0 rows ⇒ `ErrNotOwned`.
  - `type Values struct { Form string; ServingSize *float64; PieceSize *float64; Per100 nutrition.Nutrition }` (declared in `values.go`, Task 4 — define it here first if Task 4 isn't done).
- Visibility rule for both searches (the core of Review Focus 1):

```sql
WHERE (f.owner_user_id IS NULL OR f.owner_user_id = $userID)
  AND NOT (f.owner_user_id IS NULL AND EXISTS (
        SELECT 1 FROM foods c WHERE c.owner_user_id = $userID AND c.based_on_food_id = f.id))
```
  Order: own foods first at equal similarity (`ORDER BY similarity DESC, (owner_user_id IS NOT NULL) DESC`).

- [ ] **Step 1: Write a SQL check script** `backend/migrations/checks/2026-11-29-visibility.sql` that, inside `begin; … rollback;`, inserts shared `Whey Protein` (id A), a copy for user 1 based on A, and runs the Step 3 search query for `'whey protien'` as user 1 and user 2. Name it `TestSearchHidesSharedWhenUserHasCopy` in a comment.
- [ ] **Step 2: Run it before implementing** — Expected: the query text doesn't exist yet in Go; run the raw SQL from Interfaces in the script. Expected output: user 1 sees only the copy row; user 2 sees only the shared row.
- [ ] **Step 3: Implement** the methods above using that WHERE clause; remove `List`, `Search`, `Insert` if no caller remains after Task 8 (leave until then).
- [ ] **Step 4: Run** `go build ./... && psql "$DATABASE_URL" -f backend/migrations/checks/2026-11-29-visibility.sql` — Expected: build OK; same visibility output.
- [ ] **Step 5: Commit** — `feat(foods): owner-aware search and personal copy storage`

### Task 4: Saving rules (values editor)

**Files:**
- Create: `backend/internal/foods/values.go`, `backend/internal/foods/values_test.go`
- Modify: `backend/internal/foods/service.go`

**Interfaces:**
- Consumes: Task 3 repository methods; Task 2 `PerServingToPer100`, `UnitForForm`.
- Produces:
  - `type SaveValuesRequest struct { BaseFoodID *int \`json:"base_food_id"\`; Draft *nutrition.Food \`json:"draft"\`; Form string \`json:"form"\`; ServingSize float64 \`json:"serving_size"\`; PerServing nutrition.Nutrition \`json:"per_serving"\` }` — exactly one of `BaseFoodID`/`Draft`.
  - `func (s *Service) SaveValues(ctx, userID int, req SaveValuesRequest) (nutrition.Food, error)`
  - errors: `ErrInvalidValues` (bad form, serving ≤ 0, negative nutrient, both/neither of base/draft), `ErrFoodNotVisible`.
  - `Service` depends on an unexported `store` interface (the Task 3 methods it uses) so tests use a fake.
- Rules (from spec "Saving on Log" table):
  - `Draft` set ⇒ `InsertUserOnly` (source `user`, `based_on_food_id` null). Draft's `PieceSize` carried over.
  - base is shared (`OwnerUserID == nil`) ⇒ `UpsertCopy(userID, base.ID, …)`.
  - base owned by `userID` ⇒ `UpdateOwned`.
  - base owned by someone else ⇒ `ErrFoodNotVisible`.
  - Stored values = `PerServingToPer100(req.PerServing, req.ServingSize)`; `serving_size` = `req.ServingSize`; `unit` = `UnitForForm(req.Form)`.

- [ ] **Step 1: Write failing tests** (fake store records calls):

```go
func TestSaveValues_DraftCreatesUserOnlyFood(t *testing.T)      // InsertUserOnly called; InsertShared never called
func TestSaveValues_SharedBaseCreatesCopy(t *testing.T)         // UpsertCopy(1, baseID, values with Per100.Calories≈387.10 for 120/31)
func TestSaveValues_SecondSaveUpdatesCopy(t *testing.T)         // base is user's own copy ⇒ UpdateOwned, no UpsertCopy
func TestSaveValues_OtherUsersFoodRejected(t *testing.T)        // errors.Is(err, ErrFoodNotVisible)
func TestSaveValues_RejectsZeroServing(t *testing.T)            // errors.Is(err, ErrInvalidValues)
func TestSaveValues_RejectsBothBaseAndDraft(t *testing.T)       // ErrInvalidValues
func TestSaveValues_FormSetsUnit(t *testing.T)                  // Form "liquid" ⇒ stored Unit "ml"
```

- [ ] **Step 2: Run** `go test ./internal/foods/` — Expected: FAIL (undefined).
- [ ] **Step 3: Implement** `SaveValues`; also add `func (s *Service) CreateShared(ctx, draft nutrition.Food) (nutrition.Food, error)` (sets `Source` to the draft's source, defaults `llm`; calls `InsertShared`) for Task 6. Remove the old `Create` and its brand-dedupe once Task 8 drops `POST /foods`.
- [ ] **Step 4: Run** `go test ./internal/foods/` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(foods): save per-serving values as personal food`

### Task 5: AI parse units, per-100 estimates, user-aware matcher

**Files:**
- Modify: `backend/internal/ai/client.go`, `internal/ai/models.go`, `cmd/api/main.go` (`aiEstimatorProvider`), `internal/foods/service.go` (`ExternalResult`, `FetchExternal`), `internal/meals/matcher.go`, `internal/meals/models.go`
- Test: `backend/internal/meals/matcher_test.go`

**Interfaces:**
- Consumes: Task 2 `ToBasis`; Task 3 search signatures.
- Produces:
  - ParseMeal tool `unit` enum: `["g","ml","oz","count","serving"]`; description: g for solids, ml for drinks, convert cups/tbsp to g or ml, `count` for discrete pieces/cans/bottles, `serving` only when the text says serving/scoop and no weight is given.
  - EstimateNutrition tool: drop `unit`/`unitquantity`/`grams_per_unit`; add `form` (enum solid|liquid), `serving_size` (number, in g or ml, the label serving), `piece_size` (number, optional, one piece in g or ml); description: all nutrient values per 100 g (solid) or per 100 ml (liquid). Required: name, calories, protein, carbs, fat, fiber, sodium, form.
  - `ai.NutritionEstimate { Name; Calories…Sodium; Form string; ServingSize *float64; PieceSize *float64 }`
  - `foods.ExternalResult` mirrors that; `FetchExternal` returns a draft `nutrition.Food{ID:0, Form, Unit: UnitForForm(Form), UnitQuantity:100, ServingSize, PieceSize, Source:"llm"}`.
  - `searcher` interface: `Resolve(ctx, userID int, query string)`, `ResolveBranded(ctx, userID int, brand, productName string)`, `FetchExternal(ctx, query, brand string) *nutrition.Food`.
  - `func (m *Matcher) ResolveItems(ctx, userID int, items []ItemRequest) []ItemResult`
  - `ItemResult`: keep `FoodName, Brand, Ambiguous, Error`; replace `Quantity/Unit` meaning with **basis** amount (`unit` ∈ g/ml); add `ParsedQuantity float64 \`json:"parsed_quantity"\``, `ParsedUnit string \`json:"parsed_unit"\``; rename `UnconfirmedFood` → `Draft *nutrition.Food \`json:"draft,omitempty"\``; `Candidates []Candidate` where `type Candidate struct { Food nutrition.Food \`json:"food"\`; Quantity float64 \`json:"quantity"\`; Unit string \`json:"unit"\`; Nutrition *nutrition.Nutrition \`json:"nutrition,omitempty"\`; Error string \`json:"error,omitempty"\` }`; `ErrorKind string \`json:"error_kind,omitempty"\`` ∈ {`unit_conversion`, `not_found`, `lookup_failed`}.
  - For a draft, the matcher computes `Quantity/Unit/Nutrition` from the draft exactly like a matched food.

- [ ] **Step 1: Update fakes and write failing tests** in `matcher_test.go` (fixtures become per-100: `Unit:"g", UnitQuantity:100, Form:"solid"`):

```go
func TestMatcher_PassesUserIDToSearch(t *testing.T)            // fake records userID 7 on Resolve
func TestMatcher_ConvertsCountToGrams(t *testing.T)            // egg PieceSize 50; item {2,"count"} ⇒ Quantity 100, Unit "g"
func TestMatcher_ConversionErrorIsPerItem(t *testing.T)        // item A "ml" of a solid ⇒ ErrorKind "unit_conversion"; item B resolves normally
func TestMatcher_DraftGetsQuantityAndNutrition(t *testing.T)   // FetchExternal draft Calories 400; {30,"g"} ⇒ Draft set, Nutrition.Calories 120
func TestMatcher_AmbiguousCandidatesCarryConvertedQuantity(t *testing.T) // two candidates, each with Quantity/Nutrition filled
```
  Keep existing ambiguity/brand tests, adjusted for new signatures.
- [ ] **Step 2: Run** `go test ./internal/meals/` — Expected: FAIL.
- [ ] **Step 3: Implement** matcher changes, AI tool schema changes, provider mapping.
- [ ] **Step 4: Run** `go test ./... && go vet ./...` — Expected: PASS.
- [ ] **Step 5: Manual AI check** — run a tiny Go test file under `internal/ai` guarded by `if os.Getenv("ANTHROPIC_API_KEY")=="" { t.Skip() }` that calls `ParseMeal("a scoop of whey and a can of diet coke")` and `EstimateNutrition("diet coke","")`. Expected: units `serving`/`count`, coke `form` `liquid`, `piece_size` ≈ 330.
- [ ] **Step 6: Commit** — `feat(meals): user-aware matching with g/ml quantities and per-100 drafts`

### Task 6: Logging a meal with resolved foods and drafts

**Files:**
- Modify: `backend/internal/meals/models.go`, `service.go`
- Create: `backend/internal/meals/save_test.go`

**Interfaces:**
- Consumes: Task 4 `CreateShared`; Task 3 `GetByID`.
- Produces:
  - `type SaveItem struct { FoodID *int \`json:"food_id"\`; Draft *nutrition.Food \`json:"draft"\`; Quantity float64 \`json:"quantity"\` }` — quantity in the food's basis unit (g/ml).
  - `type SaveRequest struct { Slot string; Items []SaveItem }`
  - `func (s *Service) Save(ctx, userID int, req SaveRequest) (Log, error)` — per item: `Draft` ⇒ `CreateShared(draft)` then use its ID; `FoodID` ⇒ `GetByID`, reject if owned by another user (`ErrFoodNotVisible`). Item row stores `quantity` and `unit = food.Unit`. Title generation unchanged (food names).
  - `func (s *Service) Calculate(ctx, userID int, items []ItemRequest) CalculateResponse` passes `userID` to the matcher.
  - Validation errors: `ErrInvalidSlot`, `ErrNoItems`, `ErrInvalidQuantity` (≤0), `ErrInvalidItem` (both/neither of FoodID/Draft).
  - `Service` uses small interfaces for repo/foods so tests fake them.

- [ ] **Step 1: Write failing tests**

```go
func TestSave_DraftBecomesSharedFood(t *testing.T)   // fake CreateShared called once; saved item FoodID = returned ID, Unit "ml" for liquid draft
func TestSave_ExistingFoodUsesID(t *testing.T)       // no CreateShared call
func TestSave_RejectsForeignFood(t *testing.T)       // food OwnerUserID=2, caller 1 ⇒ ErrFoodNotVisible; repo.Save never called
func TestSave_RejectsZeroQuantity(t *testing.T)      // ErrInvalidQuantity
func TestSave_RejectsItemWithBothIDAndDraft(t *testing.T) // ErrInvalidItem
```
- [ ] **Step 2: Run** `go test ./internal/meals/` — Expected: FAIL.
- [ ] **Step 3: Implement**; `hydrate` uses `CalculateNutrition(food, item.Quantity, item.Unit)` (g/ml) — remove any `grams_per_unit` use.
- [ ] **Step 4: Run** `go test ./...` — Expected: PASS.
- [ ] **Step 5: Commit** — `feat(meals): log meals from resolved foods and drafts`

### Task 7: HTTP routes

**Files:**
- Modify: `backend/internal/api/handlers.go`, `backend/cmd/api/main.go`

**Interfaces:**
- Consumes: Tasks 4–6.
- Produces (all behind `RequireAuth`):
  - `POST /chat/meal` → `{ parsed, result: { items: ItemResult[], total }, needs_clarification }` (moved behind auth; `Calculate(ctx, userID, …)`).
  - `PUT /foods/values` body `SaveValuesRequest` → `200 nutrition.Food`; `ErrInvalidValues` ⇒ 400; `ErrFoodNotVisible`/`ErrNotOwned` ⇒ 404.
  - `POST /meals` body `SaveRequest` → `200 Log`; validation errors ⇒ 400.
  - `/meals/calculate` moves behind auth.
  - Removed: `POST /foods`, `POST /foods/estimate`, `GET /foods`, `GET /foods/search`, `POST /nutrition/calculate`, `POST /ai/parse-meal` (no remaining client; web frontend is out of scope).
  - `needsClarification`: true if any item `Ambiguous`, has `Error`, or has `Draft`.

- [ ] **Step 1: Implement** handlers and routes; delete now-unused service/repo methods (`foods.Service.Create`, `Search`, `List`, repo `Insert`, `Search`, `List`).
- [ ] **Step 2: Run** `go vet ./... && go test ./...` — Expected: PASS.
- [ ] **Step 3: Local end-to-end** — start `PORT=8099 go run ./cmd/api`, mint a token as in the delete-endpoint check (temporary test calling `auth.NewSigner(os.Getenv("JWT_SECRET")).IssueSession(<user id>)`, deleted afterwards), then:
  - `POST /chat/meal {"text":"30g whey protein and a can of diet coke"}` ⇒ 200, two items with `draft`, units `g` and `ml`.
  - `PUT /foods/values` with the coke draft, `form:"liquid"`, `serving_size:330`, per_serving calories 1 ⇒ 200, `owner_user_id` = user, `source:"user"`.
  - `POST /meals` with whey `draft` + coke `food_id` ⇒ 200; `psql` shows whey `source=llm owner null`, coke `source=user`.
  - Repeat `/chat/meal` same text ⇒ coke now matched to the user's food (no draft).
  - Clean up: `TRUNCATE meal_log_items, meal_logs, foods RESTART IDENTITY` (test data only; confirm nothing else was logged meanwhile).
- [ ] **Step 4: Commit** — `feat(api): authenticated chat, values save, and new meal logging routes`

### Task 8: Mobile types, client, and math helpers

**Files:**
- Modify: `mobile/src/types/api.ts`, `mobile/src/api/client.ts`
- Create: `mobile/src/nutritionMath.ts`

**Interfaces:**
- Produces:
  - TS `Food` mirrors Go JSON (`form`, `unit: 'g'|'ml'`, `unitquantity`, `serving_size?`, `piece_size?`, `source`, `owner_user_id?`, `based_on_food_id?`); `ItemResult` mirrors Task 5 (`quantity`, `unit`, `parsed_quantity`, `parsed_unit`, `matched_food?`, `draft?`, `nutrition?`, `ambiguous`, `candidates?: Candidate[]`, `error?`, `error_kind?`). Remove `NutritionEstimate`, `grams_per_unit`.
  - `saveFoodValues(req: { base_food_id?: number; draft?: Food; form: 'solid'|'liquid'; serving_size: number; per_serving: Nutrition }): Promise<Food>`
  - `saveMeal(items: { food_id?: number; draft?: Food; quantity: number }[], slot: Slot): Promise<MealLog>`
  - Remove `estimateFood`, `createFood`.
  - `nutritionMath.ts`: `scale(per100: Nutrition, amount: number): Nutrition` (`v * amount / 100`), `perServingToPer100(perServing: Nutrition, servingSize: number): Nutrition | null` (null if `servingSize <= 0`), `per100ToPerServing(per100: Nutrition, servingSize: number): Nutrition`, `foodPer100(food: Food): Nutrition`. Display-only mirrors of Go.

- [ ] **Step 1: Implement**.
- [ ] **Step 2: Run** `cd mobile && npx tsc --noEmit` — Expected: errors only in `LogMealSheet.tsx`/`EstimateFoodForm.tsx` (fixed in Task 10). Note them.
- [ ] **Step 3: Commit** — `feat(mobile): API types and client for per-100 foods`

### Task 9: Result card and editors (mobile components)

**Files:**
- Create: `mobile/src/components/MinusButton.tsx`, `MealResultCard.tsx`, `QuantityEditorSheet.tsx`, `ValuesEditorSheet.tsx`

**Interfaces:**
- Consumes: Task 8 types and `nutritionMath`.
- Produces:
  - `type ResultRow = { key: string; name: string; food: Food | null /* null while ambiguous/error */; isDraft: boolean; quantity: number; unit: 'g'|'ml'; candidates?: Candidate[]; errorKind?: string }`
  - `MinusButton({ onPress, accessibilityLabel })` — 30×30, styles per Global Constraints.
  - `MealResultCard({ rows, trackedMacros, slotLabel, saving, onEditQuantity(row), onEditValues(row), onRemove(row), onPickCandidate(row, candidate), onLog })` — layout B: total kcal (Σ `scale(foodPer100(food), quantity)`), meal-total chips via `NutritionTags` (follow Goals), per row: name, amount chip `"{quantity} {unit} ✎"`, values chip `"{kcal} kcal · P{p} C{c} F{f}[ Fb{fb}][ Na{na}] /100{unit} ✎"` (always P/C/F; Fb/Na only if tracked; values rounded to integers), `MinusButton`. Ambiguous row: candidate names as tappable chips instead of value chips. `errorKind === 'unit_conversion'`: amount chip text red `"set amount ✎"`. Log button `Log to {slotLabel}`, disabled when any row lacks `food` or `quantity <= 0`, or rows empty.
  - `QuantityEditorSheet({ row, onClose, onDone(quantity: number) })` — numeric field + `{unit}`/`servings` segmented toggle (servings shown only if `food.serving_size`); caption `1 serving = {serving_size} {unit}`; Done disabled unless value > 0; returns amount in `unit`.
  - `ValuesEditorSheet({ row, trackedMacros, onClose, onSaved(food: Food) })` — g/ml switch (initial from `food.form`), serving size (prefill `food.serving_size ?? 100`), per-serving fields Calories, Protein, Carbs, Fat, + Fiber/Sodium if tracked (prefilled via `per100ToPerServing`), live line `= {kcal} kcal · P{p} C{c} F{f} per 100 {unit}` (green), button `Save` disabled until a field changes and serving size > 0; Save calls `saveFoodValues` with `draft` (if `row.isDraft`) or `base_food_id: food.id`; error text `Could not save. Try again.` Untracked fiber/sodium are sent unchanged from current values.
  - Both editors are bottom-sheet `Modal`s in the existing sheet style (`colors.surfaceSunken`, `radius.sheet`, `SheetCloseButton`), keyboard handled like `LogMealSheet` (pad by keyboard height).

- [ ] **Step 1: Implement** the four components.
- [ ] **Step 2: Run** `npx tsc --noEmit` — Expected: no new errors in these files.
- [ ] **Step 3: Commit** — `feat(mobile): meal result card, quantity and values editors`

### Task 10: Wire the Log a meal sheet

**Files:**
- Modify: `mobile/src/components/LogMealSheet.tsx`, `mobile/src/components/MealsBySlot.tsx`
- Delete: `mobile/src/components/EstimateFoodForm.tsx`

**Interfaces:**
- Consumes: Task 9 components; Task 8 client.
- Behavior:
  - Assistant entry state becomes `{ role: 'assistant'; rows: ResultRow[]; saved: boolean; saving: boolean; savedSlot: Slot | null }`, built from `chatMeal` items: matched ⇒ `food = matched_food`; draft ⇒ `food = draft, isDraft = true`; ambiguous ⇒ `food = null, candidates`; error ⇒ `food = null, errorKind`.
  - Picking a candidate sets `food`, `quantity`, `unit` from the `Candidate`.
  - Values `onSaved(food)` replaces the row's `food`, sets `isDraft = false`.
  - Remove (−) drops the row.
  - Log calls `saveMeal(rows.map(r => r.isDraft ? { draft: r.food, quantity } : { food_id: r.food.id, quantity }), slot)`.
  - Remove `convertToEstimateBasis`, `estimateTotal`, `needsEstimate` usage, and `EstimateFoodForm`.
  - `MealsBySlot` ingredient lines read `"{quantity} {unit} {name}"` with `unit` g/ml (rounded quantity).
- [ ] **Step 1: Implement**.
- [ ] **Step 2: Run** `npx tsc --noEmit` — Expected: clean.
- [ ] **Step 3: Simulator check** against a local backend (`EXPO_PUBLIC_API_BASE_URL=http://<LAN IP>:8099`): log "30g whey protein and a can of diet coke"; edit coke values (serving 330 ml, 1 kcal) ⇒ Save ⇒ row shows `0 kcal … /100ml`; change whey amount to 1 serving; − on one row; Log ⇒ Today shows the meal with g/ml quantities. Screenshot each state.
- [ ] **Step 4: Commit** — `feat(mobile): Log a meal result card replaces estimate chat flow`

### Task 11: Ship

- [ ] **Step 1:** Confirm production tables are empty or contain only data you're willing to drop (`select count(*)` on `foods`, `meal_logs`). If not empty, ask the user before truncating.
- [ ] **Step 2:** Apply `backend/migrations/2026-11-29-foods-ownership.sql` to Supabase if not already applied in Task 1.
- [ ] **Step 3:** Push `main`; wait for Render (`DELETE /meals/1` ⇒ 401 and `PUT /foods/values` without auth ⇒ 401).
- [ ] **Step 4:** `cd mobile && npx eas update --channel preview --environment preview --platform ios --non-interactive --message "Log a meal redesign"`.
- [ ] **Step 5:** Update CLAUDE.md resume bullets if wording about units/foods changed (e.g. "grams-per-unit reference" ⇒ "per-100 g/ml basis with per-piece and per-serving conversion; per-user food copies").
