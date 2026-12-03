# Everyday units, converted by the backend

Date: 2026-12-02
Status: approved

## Why
Logging "20oz ube latte" produced a card with no ml amount: `oz` only meant
weight, so a drink measured in ounces failed conversion and the user had to
convert to ml by hand. More broadly, the AI currently guesses g/ml for any
unit outside g/ml/oz/count/serving — nutrition maths the backend should own.

## What
- Liquids (foods measured in ml): `ml`, `l`, `oz` (= US fluid ounce), `tsp`,
  `tbsp`, `cup` all convert to ml.
- Solids (foods measured in g): `g`, `kg`, `oz` (weight), `lb` convert to g.
- `count` and `serving` unchanged.
- Volume units on a solid, or kg/lb on a liquid, stay a unit mismatch (the
  card's existing "set amount" path).
- The AI passes the unit the user said (from the list above) instead of
  converting it. Spoons/cups of a **solid** (peanut butter, rice): the AI
  still estimates grams, as today — needs a per-food density (out of scope).
- Meal card amount shows the user's amount beside the converted one when they
  differ: "20 oz · 591 ml". Saved items stay in g/ml (DB unchanged).

## Approaches
- **A (picked):** fixed conversions in the backend; AI keeps estimating only
  spoon/cup amounts of solids.
- B: A plus a stored density per food so solid spoons convert too — DB
  change and per-food data; deferred.
- C: only reinterpret oz on drinks — fixes the latte, leaves other units to
  AI guesses.

## Conversions (US)
fl oz 29.5735 ml · tsp 4.92892 ml · tbsp 14.7868 ml · cup 236.588 ml ·
l 1000 ml · oz 28.3495 g · lb 453.592 g · kg 1000 g.

## How
- `nutrition.ToBasis` (Go) gains the units; the app's mirror
  `nutritionMath.toBasis` matches it. Unit tests both sides, including
  "20 oz of a drink = 591.47 ml".
- Parse schema (`internal/ai/client.go`) unit enum widened; description says
  to keep the user's unit, and to estimate grams only for spoons/cups of
  solids. Label reader's `amount_unit` widened the same way.
- `amountChipText` shows `parsed · basis` when the parsed unit differs.
- No DB migration (meal_log_items stays g/ml).

## Change during build
Live check showed the AI keeps "2 tbsp" for peanut butter and olive oil even
when told to convert, which would leave those cards at "set amount". So the
AI now also returns `volume_in_g` (its weight estimate) for any volume; the
backend (and the app, for edit messages) uses it only when the matched food
is stored by weight. Drinks still convert exactly from the volume.
