# Log meals to a past day from History

Date: 2026-12-01
Status: approved

## Why
Users forget to log; History should let them add meals to the day they ate them.

## What (agreed)
- History, empty day: tapping "Nothing logged" opens Log a meal for that date.
- History, day with meals: a "＋ Add meal" button beside the "N meals ⌄" toggle (visible when collapsed).
- The sheet says "Logging for Sun, Nov 29"; slot defaults to Lunch (changeable); voice/typing/photo work as usual.
- Back-dated meals are saved at local noon of that date and flagged `backdated`; they show **no time** anywhere meals are listed.
- After logging, History refreshes that day.

## Backend
- Migration: `ALTER TABLE meal_logs ADD COLUMN backdated boolean NOT NULL DEFAULT false;` (additive; applied to production with the user's OK).
- `POST /meals` accepts optional `logged_at` (RFC 3339, client sends local noon of the chosen date). Present → stored as given with `backdated = true`. Rejected if more than 5 minutes in the future.
- Log JSON gains `backdated`.

## Approaches
- **Client sends `logged_at` (picked):** the client already knows its timezone and the date; no server timezone logic.
- Server takes `date` + tz offset and computes noon: duplicates client logic server-side.

## Non-goals
Choosing a time; editing a meal's date; adding to today from History (Today tab does that).
