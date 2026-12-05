# Burned Calories in Summary Card Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move History's "kcal burned" line into the summary card, centred above the calories bar with a running icon.

**Architecture:** `HistoryScreen` passes `burnedByDate[selectedDate]` through `Dashboard` into `SummaryBars`, which renders the line above the calories row. The text comes from the existing, tested `dayBurnedText`.

**Tech Stack:** React Native (Expo SDK 57), `@expo/vector-icons` `MaterialCommunityIcons`, jest.

**Spec:** docs/superpowers/specs/2026-12-05-burned-in-summary-card-design.md

## Global Constraints

- Icon: `MaterialCommunityIcons` name `run`.
- Text: `dayBurnedText(burned)` ("2,340 kcal burned"); null means render nothing (no empty gap).
- Calories bar behaviour unchanged; Today screen (non-compact Dashboard) unchanged.
- Don't run prettier on whole files.

## Review Focus

- `burned` undefined / 0 (no Health, Health denied, still loading): no line and no spacing.
- Switching days: line shows the selected day's value, never the previous day's.
- Line stays centred and on one line on a ~375 pt wide phone.
- Accessibility: read as "2,340 kcal burned", icon not announced separately.

(All are rendering behaviour; the project has no component-render tests and `dayBurnedText`'s null cases are already covered in `weekSummary.test.ts`. Verified by typecheck plus a look on device.)

---

### Task 1: Burned line in SummaryBars

**Files:**
- Modify: `mobile/src/components/SummaryBars.tsx` (props + a row above the items)
- Modify: `mobile/src/components/Dashboard.tsx` (new `burned?: number` prop, passed to `SummaryBars` in the compact branch)
- Modify: `mobile/src/screens/HistoryScreen.tsx` (delete the `styles.burned` Text above the card and its style; pass `burned={burnedByDate[selectedDate]}` to `Dashboard`)

**Interfaces:**
- Produces: `SummaryBars` prop `burned?: number`; `Dashboard` prop `burned?: number`.

- [ ] **Step 1:** In `SummaryBars`, compute `const burnedText = dayBurnedText(burned)`; when non-null render, before the mapped rows, a centred row: `<MaterialCommunityIcons name="run" />` (size ~16, `colors.textMuted`) + Text (semiBold 14, `colors.textMuted`, tabular-nums), with `accessible` and `accessibilityLabel={burnedText}`.
- [ ] **Step 2:** Thread `burned` through `Dashboard` and `HistoryScreen`; remove the old line and `burned` style from `HistoryScreen`.
- [ ] **Step 3:** Verify. Run: `cd mobile && npx tsc --noEmit && npx jest`. Expected: no type errors; all suites pass.
- [ ] **Step 4:** Commit `feat(mobile): calories burned sits in History's summary card above the calories bar`, push to main, publish OTA (preview channel).
