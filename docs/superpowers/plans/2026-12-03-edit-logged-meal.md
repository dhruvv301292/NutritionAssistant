# Edit a Logged Meal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Logged meals show each food's per-user corrected values, and an Edit box lets the user change a logged meal's amounts and correct its foods' macros.

**Architecture:** Backend: when hydrating a user's logged meals, resolve each item's food to that user's personal copy (`owner_user_id = user AND based_on_food_id = food_id`) if one exists. App: an Edit button on an expanded meal opens `MealEditSheet` — amount chips (QuantityEditorSheet, saved with `updateMeal`) and macro chips (ValuesEditorSheet, saved immediately via the existing values endpoint).

**Tech Stack:** Go (pgx, chi), Postgres; Expo SDK 57 / React Native, node:test.

**Spec:** `docs/superpowers/specs/2026-12-03-edit-logged-meal-design.md`

## Global Constraints

- No DB migration and no data rewrite (approach B). Never touch `users`/`user_goals`.
- DB tests TRUNCATE: only `TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp"`.
- Only the requesting user's meals resolve to their copy; other users see the shared food.
- Amount saves: `PUT /meals/{id}` with the meal's own slot and every item. Macro saves: existing `saveFoodValues` with `base_food_id` = the food shown.
- Deploy order: backend push → wait for Render → app OTA (runtime 1.1.0).
- Box title copy: `Edit meal`; buttons `Save`, `Cancel`; the Edit button sits next to Delete.

## Review Focus

1. A user with no copy of a food: meals show the shared food exactly as before.
2. Another user's copy of the same food never leaks into this user's meals.
3. Correcting a food's macros in the box updates the box totals right away, and after Save/Cancel the day shows the corrected values in every meal using that food.
4. A meal with a food that didn't load: Save disabled with "Couldn't load every food in this meal." (as in the Move/Copy box).
5. Saving amounts fails: box stays open with "Couldn't save. Try again.", nothing changed.

---

### Task 1: Backend — meals use the user's corrected copy

**Files:**
- Modify: `backend/internal/foods/repository.go`, `backend/internal/foods/service.go`, `backend/internal/meals/service.go` (foodStore interface, `hydrate`)
- Test: `backend/internal/foods/repository_db_test.go`, `backend/internal/meals/save_test.go` (fakeFoods) + a new test in `backend/internal/meals/` service tests

**Interfaces:**
- Produces:
  - `func (r *Repository) GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error)` — the user's copy based on `id` if one exists, else food `id`; `ErrNotFound` if neither.
  - `func (s *Service) GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error)` (foods service, delegates).
  - meals `foodStore` gains `GetForUser`; `hydrate` calls `s.foodService.GetForUser(ctx, logs[i].UserID, item.FoodID)`.

- [ ] **Step 1: Write failing tests**
  - `TestDB_GetForUserPrefersTheUsersCopy`: shared whey; user 1 `UpsertCopy` with 387 kcal. `GetForUser(1, shared.ID)` → copy (387, `BasedOnFoodID == shared.ID`); `GetForUser(2, shared.ID)` → shared (400); `GetForUser(1, 999999)` → `ErrNotFound`.
  - `TestDailySummary_ItemsUseTheUsersCorrectedFood` (meals, fakes): a log for user 7 with item food 10 (sodium 1000/100 g, quantity 100); fakeFoods maps user 7 + food 10 → copy id 11 with sodium 200. The summary item's `Food.ID == 11` and `Nutrition.Sodium == 200`.
- [ ] **Step 2: Run** `cd backend && TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp" go test ./internal/foods ./internal/meals` — Expected: FAIL (undefined GetForUser).
- [ ] **Step 3: Implement** — one query: `SELECT … FROM foods f WHERE f.id = COALESCE((SELECT c.id FROM foods c WHERE c.owner_user_id = $1 AND c.based_on_food_id = $2), $2)`. Add `GetForUser` to fakeFoods (copies map keyed by user+id, falls back to byID).
- [ ] **Step 4: Run** same command plus `go vet ./... && go test ./...` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(backend): logged meals use the user's corrected copy of a food`.

### Task 2: App — Edit meal box

**Files:**
- Create: `mobile/src/components/MealEditSheet.tsx`
- Modify: `mobile/src/components/MealsBySlot.tsx` (Edit button in `MealCard` actions, renders the sheet)
- Test: `mobile/src/__tests__/mealDrag.test.ts`

**Interfaces:**
- Consumes: `rowsFromMeal`, `moveBody`, `allFoodsLoaded` (mealDrag); `updateMeal`, `saveFoodValues`; `mealTotal`, `amountChipText`, `valuesChipText` (resultRows); `QuantityEditorSheet`, `ValuesEditorSheet`, `EditorSheet`, `NutritionTags`.
- Produces: `<MealEditSheet meal: MealLog | null; trackedMacros: TrackedMacro[]; onClose(changed: boolean): void />`. Rows from `rowsFromMeal(meal)`. Amount chip → QuantityEditorSheet → row quantity. Macros chip (`valuesChipText`) → ValuesEditorSheet → `onSaved(food)` replaces that row's `food` and `unit` and marks the box changed. Save → `updateMeal(meal.id, moveBody(meal.slot, rows))`, `haptics.success()`, `onClose(true)`. Cancel → `onClose(changed)` (macro edits are already saved). `MealCard` calls `onChanged()` when closed with `changed`.

- [ ] **Step 1: Write the failing test** `moveBody keeps the meal's own slot when saving edited amounts`: `moveBody(meal.slot, rows with rice 120)` → `{slot:'lunch', items:[{id:7,quantity:230},{id:8,quantity:120}]}` — passes already if helpers are right; it pins the Edit box's request shape. Run `cd mobile && npm test` and confirm it runs (a passing pin is acceptable: Ruling recorded).
- [ ] **Step 2: Implement** the sheet and the Edit button (Feather `edit-2`, same `actionGhost` style as Delete). Error copy and disabled states per Review Focus 4–5.
- [ ] **Step 3: Run** `npx tsc --noEmit && npm test` — Expected: pass.
- [ ] **Step 4: Commit** `feat(mobile): edit a logged meal's amounts and its foods' macros`.

### Task 3: Ship

- [ ] Push backend commit; wait ~8 min for Render (no new route to probe — ask the user to check old meals after a correction).
- [ ] Push app commit; `npx eas update --channel preview --environment preview --platform ios --non-interactive --message "Edit logged meals"` — Expected: `Runtime version 1.1.0`.
