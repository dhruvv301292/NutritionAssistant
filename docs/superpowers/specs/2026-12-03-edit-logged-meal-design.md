# Edit a logged meal and its foods' macros — design

Status: draft for approval (2026-12-03). Size: a small change (backend
read path + one app box).

## Why

The user's wife logged many meals without noticing that some foods' sodium
values were wrong. She needs to correct those foods so every day she ate
them adds up correctly, and to fix amounts on a logged meal.

## Goals

- An **Edit** button on an expanded logged meal (Today and History), next
  to Delete. It opens an "Edit meal" box: the meal's title, total kcal and
  macro tags, and each food with two chips:
  - **amount** — opens QuantityEditorSheet; changes this meal only;
  - **macros** — opens the existing ValuesEditorSheet; corrects the food
    for this user **everywhere**: every past meal of hers using it, and
    future logs.
- Save (amounts) and Cancel. Macro corrections save as soon as the values
  editor's Save is tapped (as in Log a meal), and the box's totals update.
- Meals already logged show a food's corrected values immediately,
  including foods corrected before this change shipped.

## Non-goals

Adding or removing foods in a logged meal; changing a meal's slot here
(drag already does that); a history of corrections or "reset to original".

## Decided

- **Approach B (chosen by the user):** when the server loads a user's
  meals, each item's food resolves to that user's personal copy of it
  (`foods.owner_user_id = user AND based_on_food_id = item.food_id`) when
  one exists, else the food itself. No meal data is rewritten. Applies
  wherever logged meals are hydrated (daily summary, meals today) and to
  the usual-food suggestions, so ticking a usual food uses her copy.
  Rejected: A — repoint her meal items to the copy on save (rewrites data,
  needs a one-off fix for earlier corrections).
- **One copy per food per user (existing rule):** the first correction of
  a shared food creates her copy; later corrections overwrite it in place
  (unique index `foods_user_copy_key`). No history is kept.
- Amount saves use the existing `PUT /meals/{id}` (slot unchanged, every
  item listed). Macro saves use the existing `saveFoodValues` with
  `base_food_id` = the food shown (shared or already hers).
- Only this user's meals change; other users keep the shared values.

## Left to the builder

The exact repository query for the copy lookup (one query per item is
fine; batching optional), whether the Edit box shares code with the
Move / Copy box, and where Edit sits in the card's action row.
