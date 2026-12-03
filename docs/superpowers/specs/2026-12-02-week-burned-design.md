# Calories burned and deficit/surplus in the week summary

Date: 2026-12-02
Status: approved

## What (agreed)
- Week summary gains **Burned** (active + resting kcal from Apple Health) and a **Deficit / Surplus / Balanced** line with a per-day average.
- Same days the summary counts (logged days, never today). Only days that also have Health data enter the balance; if some counted days lack Health data both lines say "(N of M days)".
- Deficit = burned − consumed > 50 kcal (green); surplus < −50 (orange); otherwise "Balanced".
- No Health data (or not available) → both lines hidden. Goal and verdict unchanged.

## How
- `readDailyBurned(dates)` in `fitnessData.ts`: daily sums of active and basal energy for the dates (one statistics query per type), asks read access for active energy (resting already granted).
- Pure `energyBalance(days, burnedByDate)` in `weekSummary.ts`, unit tested.
- Fetched alongside the day summaries on long-press. OTA only (Health module already installed).
