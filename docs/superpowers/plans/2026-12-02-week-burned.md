# Week Burned — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Spec:** `docs/superpowers/specs/2026-12-02-week-burned-design.md`

## Review Focus
1. Counted day without Health data must not enter consumed for the balance (Task 1 test).
2. Health unavailable / permission denied → lines hidden, summary still shows (Task 2).
3. Older installs without the module → no crash (lazy require already in fitnessData).

### Task 1: `energyBalance`
- [ ] Tests: deficit (burn 12,610 vs 9,840 over 5 days → deficit 2,770, 554/day); surplus; balanced within 50; partial Health days (4 of 5 → consumed only those 4); no data → null; unlogged days ignored.
- [ ] Implement; commit.

### Task 2: Health read + card
- [ ] `readDailyBurned`; HistoryScreen fetches it with the day summaries; WeekSummaryCard renders Burned + balance lines. tsc, tests, commit.
