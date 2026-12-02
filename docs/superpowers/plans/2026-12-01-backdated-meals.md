# Back-dated Meals — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add meals to past days from History; such meals show no time.
**Spec:** `docs/superpowers/specs/2026-12-01-backdated-meals-design.md`

## Global Constraints
- Migration additive only; never touch existing rows. DB tests on `nutrichat_dev` only.
- Future `logged_at` (> now + 5 min) → 400.
- Copy: "Logging for {Weekday short}, {Mon d}", "＋ Add meal".

## Review Focus
1. A past date in a timezone far from UTC must land on that local day (client sends local noon) — Task 2 test.
2. Old clients that send no `logged_at` keep today's behaviour (now, backdated=false) — Task 1 test.
3. Backdated meal for a day History has cached must refresh that day — Task 2.
4. Meal lists everywhere (History, Today, breakdown sheets) hide the time only for backdated meals — Task 2.

### Task 1: Backend
- [ ] Failing tests: `TestSave_BackdatedPassesLoggedAt` (fake repo receives loggedAt and the log comes back backdated), `TestSave_RejectsFutureLoggedAt` (ErrInvalidLoggedAt), `TestSave_NoLoggedAtIsNow` (repo gets nil).
- [ ] Repo `Save(..., loggedAt *time.Time)` inserts `COALESCE($4, now())`, `backdated = $4 IS NOT NULL`; select/scan `backdated` everywhere logs are read. DB test: backdated row round-trips.
- [ ] Migration `backend/migrations/2026-12-01-0-meal-backdated.sql`; apply to `nutrichat_dev`.
- [ ] Handler maps 400 for ErrInvalidLoggedAt. Full suite green. Commit.

### Task 2: App
- [ ] Failing test: `backdatedLoggedAt('2026-11-29')` = ISO of local 12:00 on Nov 29 (parse back → local date/hour).
- [ ] `saveMeal(items, slot, loggedAt?)`; `MealLog.backdated?`; MealsBySlot hides time when backdated.
- [ ] LogMealSheet prop `forDate?: string` (+ mode `'idle'`), header line, default slot lunch, saves with `backdatedLoggedAt(forDate)`.
- [ ] History: empty card pressable + "＋ Add meal" button; sheet `onMealSaved` drops the day from cache and reloads.
- [ ] `npm test`, `tsc`, simulator check. Commit.
