# Cooked Weight From Raw Nutrition Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "150g cooked ground chicken" uses the user's own raw label scaled by a raw→cooked ratio, through a linked personal "cooked version" food.

**Architecture:** `foods` gains `cooked_from_food_id` + `cooked_yield`. A cooked version is a personal food whose per-100 g values are the raw food's ÷ yield, stored and recomputed on every write to the raw food or the yield. The matcher, for a cooked preparation, resolves the bare name to the user's own raw food and follows the link (creating the version on first use). The app shows a ratio line under cooked rows and routes their macros chip to the raw label.

**Tech Stack:** Go (pgx, chi), Postgres; Anthropic tool use; Expo SDK 57 / React Native, node:test.

**Spec:** `docs/superpowers/specs/2026-12-04-cooked-from-raw-design.md`

## Global Constraints

- `cooked_yield` = cooked weight ÷ raw weight; defaults: name contains "ground chicken" → 0.75 (checked first), contains "rice" → 3.0 (case-insensitive, whole word); else AI suggestion, accepted only in 0.2–5.0.
- Cooked words: `cooked, roasted, boiled, grilled, baked, braised, steamed, fried, broiled, poached`.
- Cooked version: owner = user, `based_on_food_id` NULL, source `user`, form `solid`, unit `g`, serving/piece size NULL, name `<raw name> (cooked)`, raw brand; nutrients = raw per-100 ÷ yield.
- Cooked versions never appear in `SearchWithScore` / `SearchBranded`.
- The LLM only suggests the ratio number; Go does all math.
- Prod migration only after the user confirms. Never touch `users` / `user_goals`.
- DB tests TRUNCATE: only `TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp"`.
- Ratio line copy: `from your raw label · ratio 0.75 ✎`; editor hint `cooked weight ÷ raw weight`.
- Deploy: migration → backend push → wait for Render → OTA (runtime 1.1.0).

## Review Focus

1. The user corrects the raw label after the cooked version exists → cooked values and every meal using it change (Task 2 test `TestDB_SaveValuesResyncsCookedVersion`).
2. "150g ground chicken" (no cooked word) never matches the cooked version (Task 2 `TestDB_SearchSkipsCookedVersions`, Task 4 `TestResolveItem_NoPreparationKeepsRawFood`).
3. The same cooked food twice in one message (concurrent goroutines) → one cooked version (Task 2 `TestDB_UpsertCookedVersionIsIdempotent`).
4. AI ratio fails or is out of range → item behaves exactly as today (Task 4 `TestResolveItem_CookedWithoutYieldFallsBack`).
5. Yield edited to 0, negative, or > 5 → rejected by server (400) and the app editor disables Save (Task 5 `TestSetCookedYield_RejectsOutOfRange`, Task 6 `parseYield` tests).

---

### Task 1: Schema + model

**Files:**
- Create: `backend/migrations/2026-12-04-0-cooked-versions.sql`
- Modify: `backend/internal/nutrition/models.go` (Food), `backend/internal/foods/repository.go` (`foodColumns`, `foodDest`)

**Interfaces:**
- Produces: `nutrition.Food.CookedFromFoodID *int \`json:"cooked_from_food_id,omitempty"\``, `nutrition.Food.CookedYield *float64 \`json:"cooked_yield,omitempty"\``.

- [ ] **Step 1: Write migration** (BEGIN/COMMIT):
  - `ALTER TABLE foods ADD COLUMN cooked_from_food_id integer REFERENCES foods(id), ADD COLUMN cooked_yield numeric(6,3) CHECK (cooked_yield > 0);`
  - `CHECK ((cooked_from_food_id IS NULL) = (cooked_yield IS NULL))` named `foods_cooked_pair`; `CHECK (cooked_from_food_id IS NULL OR (owner_user_id IS NOT NULL AND based_on_food_id IS NULL))` named `foods_cooked_is_personal`.
  - `CREATE UNIQUE INDEX foods_user_cooked_key ON foods (owner_user_id, cooked_from_food_id) WHERE cooked_from_food_id IS NOT NULL;`
  - Recreate `foods_user_only_key` with `AND cooked_from_food_id IS NULL` added to its WHERE (so a cooked version never collides with a user-only food of the same name). `InsertUserOnly`'s `ON CONFLICT ... WHERE` must repeat the new predicate.
- [ ] **Step 2: Apply locally:** `psql "postgres:///nutrichat_dev?host=/tmp" -f backend/migrations/2026-12-04-0-cooked-versions.sql` — Expected: `COMMIT`.
- [ ] **Step 3: Add the two fields** to Food, `foodColumns` (`f.cooked_from_food_id, f.cooked_yield`) and `foodDest`; update `InsertUserOnly`'s conflict predicate.
- [ ] **Step 4: Run** `cd backend && go vet ./... && TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp" go test ./...` — Expected: PASS (existing tests unchanged).
- [ ] **Step 5: Commit** `feat(backend): foods can be a linked cooked version of a raw food` (add the migration file too).

### Task 2: Cooked versions in the foods package

**Files:**
- Create: `backend/internal/foods/cooked.go`, `backend/internal/foods/cooked_test.go`
- Modify: `backend/internal/nutrition/` (new `cooked.go`), `backend/internal/foods/repository.go`, `backend/internal/foods/service.go`, `backend/internal/foods/values.go`, `backend/internal/foods/values_test.go` (fakeStore), `backend/internal/foods/repository_db_test.go`

**Interfaces:**
- Consumes: Task 1 fields.
- Produces:
  - `nutrition.CookedWords []string`; `func nutrition.IsCookedWord(s string) bool` (any cooked word appears as a whole word, case-insensitive).
  - `func nutrition.CookedPer100(raw Nutrition, yield float64) Nutrition` (each field ÷ yield).
  - `func foods.DefaultCookedYield(rawName string) (float64, bool)`.
  - `type foods.YieldEstimator interface { EstimateCookedYield(ctx context.Context, foodName string) (float64, error) }`; `func (s *Service) SetYieldEstimator(e YieldEstimator)`.
  - Repository (+ store interface + fakeStore): `GetCookedVersion(ctx, userID, rawID int) (nutrition.Food, error)` (ErrNotFound if none); `UpsertCookedVersion(ctx, userID int, raw nutrition.Food, yield float64) (nutrition.Food, error)` (insert; on conflict on `foods_user_cooked_key` return the existing row unchanged); `SetCookedYield(ctx, userID, cookedID int, yield float64) (nutrition.Food, error)` (recompute from the raw row; ErrNotOwned if not the user's cooked version); `SyncCookedVersion(ctx, userID, rawID int) error` (recompute the user's cooked version of rawID, no-op if none).
  - `func (s *Service) CookedVersion(ctx, userID int, raw nutrition.Food) (nutrition.Food, error)` — existing link → it; else yield = DefaultCookedYield, else estimator (must be in [0.2, 5.0]); no yield → `ErrNoYield`; then UpsertCookedVersion.
  - `func (s *Service) SetCookedYield(ctx, userID, cookedID int, yield float64) (nutrition.Food, error)` — yield outside [0.2, 5.0] → `ErrInvalidValues`.
  - `var ErrNoYield = errors.New("no cooked yield")`.
  - `SaveValues`: base food that is a cooked version → `ErrInvalidValues` ("edit the raw food"); after any successful write, `SyncCookedVersion(ctx, userID, saved.ID)`.

- [ ] **Step 1: Write failing tests**
  - `TestCookedPer100`: raw {cal 200, protein 20, sodium 80}, yield 0.75 → {266.67, 26.67, 106.67} (±0.01).
  - `TestIsCookedWord`: "cooked"→true, "Grilled"→true, "uncooked"→false, "raw"→false, ""→false.
  - `TestDefaultCookedYield`: "Ground Chicken"→0.75; "Kirkland Lean Ground Chicken"→0.75; "Jasmine Rice"→3.0; "rice"→3.0; "Licorice"→false; "Chicken Breast"→false.
  - `TestCookedVersion_UsesDefaultBeforeEstimator` (fakes): raw "Jasmine Rice" → UpsertCookedVersion called with 3.0, estimator not called.
  - `TestCookedVersion_EstimatorOutOfRangeIsNoYield`: raw "Salmon", estimator returns 7 → `ErrNoYield`, no write.
  - `TestCookedVersion_ExistingLinkReused`: GetCookedVersion returns food 50 → returned, no write, no estimator.
  - `TestSaveValues_CookedVersionRejected`: base food has CookedFromFoodID → `ErrInvalidValues`.
  - `TestSaveValues_SyncsCookedVersion`: owned base → calls include `UpdateOwned` then `SyncCookedVersion`.
  - `TestSetCookedYield_RejectsOutOfRange` (service): 0, -1, 5.5 → `ErrInvalidValues`.
  - DB tests: `TestDB_UpsertCookedVersionCreatesLinkedFood` (user 1 InsertUserOnly "Ground Chicken" 200 kcal/100 g with serving 112 → cooked: name "Ground Chicken (cooked)", calories ≈266.67, serving nil, CookedFromFoodID = raw.ID, yield 0.75, owner 1); `TestDB_UpsertCookedVersionIsIdempotent` (two calls → same ID); `TestDB_SaveValuesResyncsCookedVersion` (service over real repo: correct raw to 240 kcal/100 g → GetCookedVersion calories 320); `TestDB_SetCookedYieldRecomputes` (0.75→0.8: calories 250); `TestDB_SearchSkipsCookedVersions` (SearchWithScore(1, "ground chicken") has no row with CookedFromFoodID set).
- [ ] **Step 2: Run** `cd backend && TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp" go test ./internal/nutrition ./internal/foods` — Expected: FAIL (undefined symbols).
- [ ] **Step 3: Implement.** Search exclusion: add `AND f.cooked_from_food_id IS NULL` to both search queries. Recompute SQL computes from the raw row in one statement (`UPDATE foods c SET calories = r.calories / c.cooked_yield, … FROM foods r WHERE r.id = c.cooked_from_food_id AND …`).
- [ ] **Step 4: Run** same command, then `go vet ./... && go test ./...` with the test DB — Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): cooked versions of a user's raw foods, kept in sync`.

### Task 3: AI ratio suggestion

**Files:**
- Modify: `backend/internal/ai/client.go`, `backend/cmd/api/main.go`, `backend/internal/ai/live_test.go`

**Interfaces:**
- Produces: `func (c *Client) EstimateCookedYield(ctx context.Context, foodName string) (float64, error)` — forced tool `record_cooked_yield` with one number `cooked_yield` ("typical cooked weight ÷ raw (as sold) weight, e.g. 0.75 for ground chicken, 3.0 for dry rice boiled"); main wires `foodService.SetYieldEstimator(aiClient)`.

- [ ] **Step 1: Write** `TestLive_EstimateCookedYield` in live_test.go (same skip guard as the other live tests): "salmon fillet" → value in [0.6, 0.95].
- [ ] **Step 2: Implement**, same model/client pattern as `VerifyBrandMatch` (no web search).
- [ ] **Step 3: Run** `cd backend && go vet ./... && go test ./...` — Expected: PASS (live test skipped). Optionally run the live test once with the API key.
- [ ] **Step 4: Commit** `feat(backend): AI suggests a typical cooked/raw weight ratio`.

### Task 4: Matcher cooked path

**Files:**
- Modify: `backend/internal/meals/matcher.go`, `backend/internal/meals/matcher_test.go`

**Interfaces:**
- Consumes: `foods.Service.CookedVersion`, `foods.ErrNoYield`, `nutrition.IsCookedWord`.
- Produces: `searcher` interface gains `CookedVersion(ctx, userID int, raw nutrition.Food) (nutrition.Food, error)`.

Unbranded path only. If `item.Preparation` is a cooked word: `Resolve(bareName)`; `preferOwn`; if not ambiguous and top food is owned by the user, has no `CookedFromFoodID`, and `!IsCookedWord(name)` → `CookedVersion` → `finalizeMatch` with it. Any error (incl. `ErrNoYield`) or other case → existing flow unchanged (query with preparation prefix).

- [ ] **Step 1: Write failing tests** (fake searcher):
  - `TestResolveItem_CookedUsesCookedVersion`: prep "cooked", name "ground chicken", own raw food 10 (200 kcal/100 g); CookedVersion → food 11 (266.67 kcal); 150 g → MatchedFood.ID 11, Nutrition.Calories ≈ 400.
  - `TestResolveItem_NoPreparationKeepsRawFood`: no prep → MatchedFood.ID 10, CookedVersion not called.
  - `TestResolveItem_CookedSharedFoodKeepsTodayPath`: top match is shared (owner nil) → Resolve called with "cooked ground chicken", CookedVersion not called.
  - `TestResolveItem_CookedWithoutYieldFallsBack`: CookedVersion returns ErrNoYield → same result as the shared path (query "cooked ground chicken").
- [ ] **Step 2: Run** `cd backend && go test ./internal/meals` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `go vet ./... && go test -race ./internal/meals && TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp" go test ./...` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): "cooked X" uses the cooked version of the user's raw X`.

### Task 5: API routes

**Files:**
- Modify: `backend/internal/api/handlers.go`, `backend/cmd/api/main.go` (routes), handler tests if the package has a pattern for them (else service tests from Task 2 cover the rules)

**Interfaces:**
- Produces: `GET /foods/{id}` → the food as the user sees it (`GetForUser`; 404 if owned by another user); `PUT /foods/{id}/cooked-yield` body `{"cooked_yield": number}` → updated cooked Food; 400 `ErrInvalidValues`, 404 `ErrNotOwned`/`ErrNotFound`.

- [ ] **Step 1: Implement** both handlers following `SaveFoodValues` (auth, JSON, error switch).
- [ ] **Step 2: Run** `cd backend && go vet ./... && go test ./...` — Expected: PASS.
- [ ] **Step 3: Commit** `feat(backend): read a food and set a cooked version's ratio`.

### Task 6: App — ratio line, ratio editor, raw-label editing

**Files:**
- Create: `mobile/src/components/YieldEditorSheet.tsx`, `mobile/src/cooked.ts`, `mobile/src/__tests__/cooked.test.ts`
- Modify: `mobile/src/types/api.ts` (Food), `mobile/src/api/client.ts`, `mobile/src/components/MealResultCard.tsx`, `mobile/src/components/LogMealSheet.tsx`, `mobile/src/components/MealEditSheet.tsx`

**Interfaces:**
- Consumes: Task 5 routes.
- Produces:
  - Food: `cooked_from_food_id?: number; cooked_yield?: number`.
  - `getFood(id: number): Promise<Food>`; `setCookedYield(id: number, yield: number): Promise<Food>`.
  - `cooked.ts`: `isCookedVersion(food: Food): boolean`; `cookedLine(food: Food): string` → `from your raw label · ratio 0.75 ✎` (ratio printed with up to 2 decimals, trailing zeros dropped: 3 → "3", 0.8 → "0.8"); `parseYield(text: string): number | null` (number in [0.2, 5], else null).
  - `<YieldEditorSheet food: Food | null; onClose(); onSaved(food: Food) />` — EditorSheet titled "Cooked ratio", one decimal input, hint `cooked weight ÷ raw weight`, Save disabled while `parseYield` is null, "Couldn't save. Try again." on failure.
  - Cooked rows (MealResultCard and MealEditSheet): ratio line under the chips opens YieldEditorSheet; `onSaved` replaces the row's food. Their macros chip: `getFood(food.cooked_from_food_id)` → ValuesEditorSheet with a row for the raw food; its `onSaved` → `getFood(cookedId)` → replace the row's food (MealEditSheet also marks `changed`).

- [ ] **Step 1: Write failing tests** in `cooked.test.ts`: `cookedLine` with 0.75 / 3 / 0.8; `isCookedVersion` true/false; `parseYield`: "0.75"→0.75, "3"→3, "0"→null, "5.5"→null, "abc"→null, ""→null, "0.2"→0.2.
- [ ] **Step 2: Run** `cd mobile && npm test` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** module, client functions, sheet, and the row wiring.
- [ ] **Step 4: Run** `npx tsc --noEmit && npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(mobile): cooked foods show their ratio and edit the raw label`.

### Task 7: Ship

- [ ] Ask the user to confirm running the migration on prod; run it with the prod URL from the env they name.
- [ ] Push backend commits; wait ~8 min for Render; `curl -s -o /dev/null -w '%{http_code}' https://nutritionassistant-1r9y.onrender.com/health` — Expected: `200`.
- [ ] Push app commit; `npx eas update --channel preview --environment preview --platform ios --non-interactive --message "Cooked foods from raw labels"` — Expected: `Runtime version 1.1.0`.
