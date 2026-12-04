# Move or copy a meal to another slot — design

Status: approved 2026-12-03 (short design: a small change).

## Why

The user ate the same food for lunch and dinner and had to describe it
twice. They want to drag a logged meal to another meal period of the same
day and choose to move it or copy it, adjusting the amounts on the way.

## Goals

- Long-press a logged meal card (Today, or any day in History) and drag it
  onto another slot of the same day.
- Releasing over a different slot opens a box: "Move or copy to <Slot>?"
  showing the meal card (title, total kcal, macro tags) and each food with
  its amount. Tapping an amount opens the existing QuantityEditorSheet;
  totals and tags recompute live. Macros are not editable.
- Buttons: Move, Copy, Cancel. Confirming commits to the DB, then the day
  reloads.

## Non-goals

Copying across days; adding or removing foods in the box; editing macros.

## Behaviour

- Gesture: long-press lifts the card (haptic), page scrolling is locked
  while dragging, the slot under the finger highlights and ticks on entering
  a new slot. Release over the card's own slot or no slot: the card returns,
  nothing changes. Snacks has no section until a snack is logged, so while
  dragging an empty Snacks drop zone appears.
- Move: `PUT /meals/{id}` with `{slot, items: [{id, quantity}]}` (existing).
  Title and time unchanged.
- Copy: `POST /meals` with `{slot, items: [{food_id, quantity}]}` (existing).
  On a past day the app sends `logged_at` = local noon of that day, the
  same convention as History "Add meal" (backdated, no time shown); on
  today it omits it (now). The copy gets a fresh AI title.
- Failure: the box stays open with an error line; nothing moves.

## Approaches

The interaction was the user's: long-press + drag, then a Move / Copy box
(they rejected nothing; earlier options were a "Copy to…" button that
saved straight away, or one that opened Log a meal prefilled). The build
uses only existing endpoints, so it ships as an app update with no backend
deploy.

## Left to the builder

Drag mechanics (overlay that follows the finger, measuring slot sections
in window coordinates), the box's exact layout, and how the screens lock
their scroll and pager swipes during a drag.
