# Fitness Calorie Import — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An "Import from Fitness" button on the Goals Calories card that sets the calorie goal to Move goal + 7-day average resting calories.

**Architecture:** App-only. A lazy-loaded HealthKit wrapper reads today's Move goal and the last 7 complete days of basal energy; a pure function computes the goal; a confirm sheet saves it through the existing goals update.

**Tech Stack:** Expo SDK 57, `@kingstinct/react-native-healthkit` (installed with `npx expo install`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-01-fitness-calorie-import-design.md`

## Global Constraints

- iOS only; button hidden when the native module is missing (lazy `require` behind `requireOptionalNativeModule`, as `labelPhoto.ts` does).
- Read-only HealthKit: Activity summary + `HKQuantityTypeIdentifierBasalEnergyBurned`. Nothing written.
- Usage string: "Allow Nutrition Assistant to read your Move goal and resting calories to suggest a calorie goal."
- Window: last 7 complete days (today excluded); average over days with data; result rounded to nearest 10.
- Copy: button "Import from Fitness"; sheet line "Move goal {m} + resting avg {r} = {t} kcal"; buttons "Use {t}" / "Cancel"; failure "Couldn't find resting/Move data in Health".
- Must not strip existing Info.plist keys (mic, camera, photos) — the `appConfig` test guards the mic; extend it.

## Review Focus

1. Days with zero/no basal data (no Watch) must be skipped, not averaged as 0 (Task 1 test).
2. Move goal 0 or missing → null, no save (Task 1 test).
3. Permission denied → HealthKit returns empty data, not an error; must show the failure message, not save a goal of ~0 (Task 1 null path + Task 2).
4. Import while a goal change is pending — saved through the same goals update path so −/+ state stays consistent (Task 2).
5. Older installs receiving the OTA must not crash (lazy require, Task 2).

---

### Task 1: `fitnessCalorieGoal`

**Files:** Create `mobile/src/fitnessGoal.ts`, `mobile/src/__tests__/fitnessGoal.test.ts`

**Interfaces — Produces:** `fitnessCalorieGoal(moveGoal: number | null, restingDailyTotals: number[]): { total: number; restingAvg: number; moveGoal: number } | null`

- [ ] **Step 1: Failing tests:**
  - `(600, [1900, 2000, 1950])` → `{ moveGoal: 600, restingAvg: 1950, total: 2550 }`
  - rounding: `(600, [1953])` → total 2550 (2553 → nearest 10), restingAvg 1953
  - skips non-positive days: `(600, [0, 2000, 0])` → restingAvg 2000
  - `(600, [])`, `(600, [0, 0])` → null; `(0, [2000])`, `(null, [2000])` → null
- [ ] **Step 2:** `npm test` → FAIL. **Step 3:** implement. **Step 4:** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat(mobile): fitnessCalorieGoal sums Move goal and average resting calories`.

### Task 2: HealthKit read + Goals button

**Files:**
- Modify: `mobile/package.json`, `mobile/app.json` (plugin with the usage string), `mobile/src/__tests__/appConfig.test.ts` (assert camera, photos, mic and health strings present in app.json plugin config)
- Create: `mobile/src/fitnessData.ts`
- Modify: `mobile/src/screens/GoalsScreen.tsx`

**Interfaces:**
- `healthAvailable(): boolean` — iOS && native module present.
- `readFitnessGoalInputs(now: Date): Promise<{ moveGoal: number | null; restingDailyTotals: number[] }>` — requests read auth, today's activity summary goal (kcal), daily basal sums for the 7 days before today.
- GoalsScreen: Calories card gets an "Import from Fitness" link-style button when `healthAvailable()`; tap → read → `fitnessCalorieGoal` → confirm sheet (in-app modal) → on "Use" set calorie goal via the screen's existing save path.

- [ ] **Step 1:** Extend `appConfig.test.ts` with a failing assertion that the healthkit plugin is configured with the usage string; run → FAIL.
- [ ] **Step 2:** `npx expo install @kingstinct/react-native-healthkit`; add plugin config; run test → PASS.
- [ ] **Step 3:** `fitnessData.ts` (API names per the installed package's types; lazy require).
- [ ] **Step 4:** GoalsScreen button + confirm sheet + failure notice.
- [ ] **Step 5:** `npm test`, `npx tsc --noEmit`; `npx expo prebuild -p ios --no-install` and check `Info.plist` has `NSHealthShareUsageDescription` plus the mic/camera/photos keys, and the entitlements file has HealthKit.
- [ ] **Step 6: Commit** `feat(mobile): import calorie goal from Fitness`.
