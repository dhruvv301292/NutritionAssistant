# Move or Copy a Meal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Long-press and drag a logged meal onto another slot of the same day, then Move or Copy it (amounts editable) and save to the DB.

**Architecture:** App-only. Pure helpers (`src/mealDrag.ts`) decide the drop slot and build request bodies; a `MoveCopySheet` modal edits amounts with the existing `QuantityEditorSheet` and calls the existing `PUT /meals/{id}` (move) or `POST /meals` (copy). `MealsBySlot` runs the drag with a `PanResponder` armed by the card's long press; screens lock scrolling, History's day swipe and the tab pager while a drag is active.

**Tech Stack:** Expo SDK 57 / React Native (Animated, PanResponder, measureInWindow), node:test, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-03-move-copy-meal-design.md`

## Global Constraints

- Same day only; no cross-day copy, no adding/removing foods, no macro editing.
- Move: `PUT /meals/{id}` body `{slot, items: [{id, quantity}]}` — must list every item of the meal.
- Copy: `POST /meals` via existing `saveMeal(items, slot, loggedAt?)`; `loggedAt = backdatedLoggedAt(day)` when the day is not today, omitted on today.
- No new native modules (ships as an OTA update on runtime 1.1.0).
- Box title copy: `Move or copy to <Slot label>?`; buttons `Move`, `Copy`, `Cancel`.

## Review Focus

1. Long-press then no movement then release: nothing happens beyond the card settling back; a plain tap still expands the card.
2. Drag released over the meal's own slot or outside every slot: no box, card returns, scroll unlocked again.
3. A day with no snacks: the Snacks drop zone appears only while dragging and accepts a drop.
4. Save fails (offline): the box stays open with an error, the meal is unchanged.
5. Copying on a past History day lands on that day (backdated), not today.

---

### Task 1: Drag and request helpers

**Files:**
- Create: `mobile/src/mealDrag.ts`
- Test: `mobile/src/__tests__/mealDrag.test.ts`

**Interfaces:**
- Produces:
  - `type SlotFrame = { slot: Slot; y: number; height: number }` (window coordinates)
  - `slotAt(y: number, frames: SlotFrame[]): Slot | null`
  - `rowsFromMeal(meal: MealLog): ResultRow[]` — one row per item with a food: `food = item.food`, `quantity = item.quantity`, `unit = item.food.unit`, `isDraft = false`, `key = 'item-' + item.id`, `name = brand + name` as in rowsFromItems; keeps the item id via `key`.
  - `itemIdOf(row: ResultRow): number` — parses the id back from the key.
  - `moveBody(slot: Slot, rows: ResultRow[]): { slot: Slot; items: { id: number; quantity: number }[] }`
  - `copyItems(rows: ResultRow[]): { food_id: number; quantity: number }[]`
  - `copyLoggedAt(day: string, today: string): string | undefined` — `backdatedLoggedAt(day)` when `day !== today`.

- [ ] **Step 1: Write the failing tests** — `slotAt` returns the frame containing y (top inclusive, bottom exclusive) and null between/outside frames; `rowsFromMeal` maps two items (230 g chicken id 7, 150 g rice id 8) to rows with those quantities and `itemIdOf` → 7, 8; `moveBody('dinner', rows)` after editing rice to 120 → `{slot:'dinner', items:[{id:7,quantity:230},{id:8,quantity:120}]}`; `copyItems` → `[{food_id, quantity}]`; `copyLoggedAt('2026-12-01','2026-12-03')` equals `backdatedLoggedAt('2026-12-01')`, and `copyLoggedAt('2026-12-03','2026-12-03')` is undefined.
- [ ] **Step 2: Run** `cd mobile && npm test` — Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `mobile/src/mealDrag.ts`.
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit` — Expected: all pass.
- [ ] **Step 5: Commit** `feat(mobile): helpers for moving and copying a meal between slots`.

### Task 2: Move / Copy box

**Files:**
- Modify: `mobile/src/api/client.ts` (add `updateMeal`)
- Create: `mobile/src/components/MoveCopySheet.tsx`

**Interfaces:**
- Consumes: Task 1 helpers; `saveMeal`; `mealTotal`, `amountChipText` from `resultRows`; `NutritionTags`; `QuantityEditorSheet`.
- Produces:
  - `updateMeal(mealId: number, body: { slot: Slot; items: { id: number; quantity: number }[] }): Promise<void>` → `PUT /meals/{id}`.
  - `<MoveCopySheet meal: MealLog | null; to: Slot | null; day: string; trackedMacros: TrackedMacro[]; onClose(): void; onDone(): void />` — visible when both `meal` and `to` are set. Shows title (meal.title or ingredient list), total kcal + `NutritionTags` from `mealTotal(rows)`, each row's name with an amount chip (`amountChipText`) opening `QuantityEditorSheet`; buttons Move / Copy (spinner while saving, both disabled while saving) / Cancel. Move → `updateMeal(meal.id, moveBody(to, rows))`; Copy → `saveMeal(copyItems(rows), to, copyLoggedAt(day, dateKey(new Date())))`. Success: `haptics.success()` then `onDone()`. Failure: error line `Couldn't save. Try again.`, box stays.

- [ ] **Step 1:** Add `updateMeal` and the component; rows reset from `rowsFromMeal(meal)` whenever `meal` changes.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test` — Expected: pass.
- [ ] **Step 3: Commit** `feat(mobile): Move or copy box with editable amounts`.

### Task 3: Drag on the meal list

**Files:**
- Modify: `mobile/src/components/MealsBySlot.tsx`, `mobile/src/components/Dashboard.tsx`, `mobile/src/screens/TodayScreen.tsx`, `mobile/src/screens/HistoryScreen.tsx`, `mobile/App.tsx`
- Create: `mobile/src/pagerLock.ts`

**Interfaces:**
- Consumes: Task 1 `slotAt`, `SlotFrame`; Task 2 `MoveCopySheet`.
- Produces:
  - `MealsBySlot` new props `day: string`, `onDragChange?: (dragging: boolean) => void`; `Dashboard` passes `day={summary.date}` and forwards `onDragChange`.
  - `pagerLock.ts`: `PagerLockContext = createContext<(locked: boolean) => void>(() => {})`, `usePagerLock()`. App provides it; `scrollEnabled` on the PagerView also requires `!pagerLocked`.

Behaviour (spec "Behaviour"): `MealCard` gets `onLongPress` (delayLongPress 300) → `haptics.tap()`, MealsBySlot records the dragged meal, calls `onDragChange(true)` and `setPagerLocked(true)`, measures every slot section with `measureInWindow` into `SlotFrame[]`. A `PanResponder` on the list container claims the gesture via `onMoveShouldSetPanResponderCapture` only while a meal is armed, refuses termination, moves the card with `translateY = dy` (Animated, scale 1.03, zIndex above siblings), highlights the slot under `moveY` (accent border on that section) and ticks on entering a new slot. Release/terminate: card springs back; if `slotAt(moveY) ` is a slot other than the meal's, open `MoveCopySheet` with it; always `onDragChange(false)` / `setPagerLocked(false)`. A long press released without moving also ends the drag (Pressable `onPressOut`). While armed, Snacks renders as an empty dashed drop zone when it has no meals. Today: `ScrollView scrollEnabled={!dragging}`. History: same, plus its day-swipe PanResponder's capture returns false while dragging (ref). `onDone` from the box calls `onChanged()`.

- [ ] **Step 1:** Implement the above.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test` — Expected: pass.
- [ ] **Step 3: Commit** `feat(mobile): long-press and drag a meal to another slot to move or copy it`.
- [ ] **Step 4: Ship** — push to main, `npx eas update --channel preview --environment preview --platform ios --non-interactive --message "Move or copy meals"`; Expected: `Runtime version 1.1.0`. Ask the user to check the Review Focus cases on the phone.
