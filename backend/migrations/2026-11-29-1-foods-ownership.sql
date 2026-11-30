-- Per-100 g/ml foods with ownership (spec:
-- docs/superpowers/specs/2026-11-29-meal-logging-redesign-design.md).
-- Assumes foods / meal_log_items are empty (wiped 2026-11-29).
BEGIN;

ALTER TABLE foods DROP CONSTRAINT IF EXISTS foods_brand_name_key;
ALTER TABLE foods DROP COLUMN grams_per_unit;

ALTER TABLE foods
  ADD COLUMN form text NOT NULL CHECK (form IN ('solid', 'liquid')),
  ADD COLUMN serving_size numeric(10,4) CHECK (serving_size > 0),
  ADD COLUMN piece_size numeric(10,4) CHECK (piece_size > 0),
  ADD COLUMN source text NOT NULL CHECK (source IN ('llm', 'usda', 'fatsecret', 'user')),
  ADD COLUMN owner_user_id integer REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN based_on_food_id integer REFERENCES foods(id) ON DELETE CASCADE;

ALTER TABLE foods ALTER COLUMN unit_quantity SET DEFAULT 100;
ALTER TABLE foods
  ADD CONSTRAINT foods_unit_check CHECK (unit IN ('g', 'ml')),
  ADD CONSTRAINT foods_unit_quantity_100 CHECK (unit_quantity = 100),
  ADD CONSTRAINT foods_form_matches_unit CHECK ((form = 'solid') = (unit = 'g')),
  ADD CONSTRAINT foods_base_only_on_personal CHECK (owner_user_id IS NOT NULL OR based_on_food_id IS NULL);

-- Shared foods: one row per (brand, name), NULL brand included.
CREATE UNIQUE INDEX foods_shared_brand_name_key ON foods (brand, name) NULLS NOT DISTINCT
  WHERE owner_user_id IS NULL;
-- One personal copy per user per shared food.
CREATE UNIQUE INDEX foods_user_copy_key ON foods (owner_user_id, based_on_food_id)
  WHERE based_on_food_id IS NOT NULL;
-- One user-only food (no shared base) per user per (brand, name).
CREATE UNIQUE INDEX foods_user_only_key ON foods (owner_user_id, brand, name) NULLS NOT DISTINCT
  WHERE owner_user_id IS NOT NULL AND based_on_food_id IS NULL;

CREATE INDEX IF NOT EXISTS foods_name_trgm_idx ON foods USING gin (name gin_trgm_ops);

ALTER TABLE meal_log_items ADD CONSTRAINT meal_log_items_unit_check CHECK (unit IN ('g', 'ml'));

COMMIT;
