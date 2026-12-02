# Meal Suggestions — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Spec:** `docs/superpowers/specs/2026-12-02-meal-suggestions-design.md`

## Review Focus
1. Fewer than 3 logged days → no suggestions (Task 1 test).
2. A suggested food that was since deleted/not visible must be skipped, not 500 (Task 1).
3. Ticking then logging, then the sheet showing the next meal — ticks reflect the new card (Task 2).
4. Same food appearing via a typed message and a tick — no duplicate row from the tick (Task 2 test).

### Task 1: Backend
- [ ] Failing tests: service `TestSuggestions_NeedsThreeDays` (fake repo days=2 → eligible false, empty slots; days=3 → eligible true with foods), `TestSuggestions_SkipsMissingFoods`; DB test `TestDB_SuggestionsRankBySlot` (3 lunches with rice, 1 with soup → rice first; latest quantity used).
- [ ] Repo `SuggestionCounts(ctx, userID, tzOffset) (days int, rows []SuggestionRow, err)`; service `Suggestions(ctx, userID, tz) (SuggestionsResponse, error)`; handler + route. Commit.

### Task 2: App
- [ ] Failing tests (`suggestions.test.ts`): `toggleSuggestion(rows, s)` adds a row with the suggestion's food/quantity, removes rows of that food when present; `isSuggested(rows, foodId)`.
- [ ] Client `getSuggestions()`; sheet fetches on show, renders checkbox chips for the slot, toggles rows on the active meal (starting one if needed). Commit.
