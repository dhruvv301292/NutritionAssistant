-- Recipes (spec: docs/superpowers/specs/2026-12-05-recipes-design.md).
-- A recipe is a personal food (foods.is_recipe) whose per-100 values are
-- computed from its ingredients, stored in recipes / recipe_ingredients.
BEGIN;

ALTER TABLE foods
  ADD COLUMN is_recipe boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT foods_recipe_is_personal CHECK (
    NOT is_recipe OR (owner_user_id IS NOT NULL AND based_on_food_id IS NULL AND cooked_from_food_id IS NULL));

-- A recipe food may share a (brand, name) with a user-only food. The old
-- foods_user_only_raw_key stays until the new backend is live (the old
-- code's ON CONFLICT infers only that index); 2026-12-05-1 drops it after
-- deploy. Until then a recipe cannot share a name with a user-only food.
CREATE UNIQUE INDEX foods_user_only_recipe_key ON foods (owner_user_id, brand, name) NULLS NOT DISTINCT
  WHERE owner_user_id IS NOT NULL AND based_on_food_id IS NULL AND cooked_from_food_id IS NULL AND NOT is_recipe;

CREATE TABLE recipes (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id),
  title text NOT NULL CHECK (btrim(title) <> ''),
  form text NOT NULL CHECK (form IN ('solid','liquid')),
  food_id integer NOT NULL UNIQUE REFERENCES foods(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX recipes_user_title_key ON recipes (user_id, lower(title));

CREATE TABLE recipe_ingredients (
  id serial PRIMARY KEY,
  recipe_id integer NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  food_id integer NOT NULL REFERENCES foods(id),
  quantity numeric(10,3) NOT NULL CHECK (quantity > 0),
  cooked_yield numeric(6,3) CHECK (cooked_yield BETWEEN 0.2 AND 5.0),
  position integer NOT NULL,
  entered_quantity numeric(10,3),
  entered_unit text
);
CREATE INDEX recipe_ingredients_food_id_idx ON recipe_ingredients (food_id);

COMMIT;
