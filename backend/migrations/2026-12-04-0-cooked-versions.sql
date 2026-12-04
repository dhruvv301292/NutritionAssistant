-- Cooked versions of a user's raw foods (spec:
-- docs/superpowers/specs/2026-12-04-cooked-from-raw-design.md).
-- A cooked version is a personal food linked to the raw food it is cooked
-- from; its per-100 g values = the raw food's / cooked_yield
-- (cooked weight / raw weight), recomputed by the backend on every write.
BEGIN;

ALTER TABLE foods
  ADD COLUMN cooked_from_food_id integer REFERENCES foods(id),
  ADD COLUMN cooked_yield numeric(6,3) CHECK (cooked_yield > 0);

ALTER TABLE foods
  ADD CONSTRAINT foods_cooked_pair CHECK ((cooked_from_food_id IS NULL) = (cooked_yield IS NULL)),
  ADD CONSTRAINT foods_cooked_is_personal CHECK (
    cooked_from_food_id IS NULL OR (owner_user_id IS NOT NULL AND based_on_food_id IS NULL));

-- One cooked version per user per raw food.
CREATE UNIQUE INDEX foods_user_cooked_key ON foods (owner_user_id, cooked_from_food_id)
  WHERE cooked_from_food_id IS NOT NULL;

-- User-only foods stay unique per (brand, name), cooked versions aside.
-- The old foods_user_only_key stays until the new backend is live (the old
-- code's ON CONFLICT only matches it); 2026-12-04-1 drops it after deploy.
CREATE UNIQUE INDEX foods_user_only_raw_key ON foods (owner_user_id, brand, name) NULLS NOT DISTINCT
  WHERE owner_user_id IS NOT NULL AND based_on_food_id IS NULL AND cooked_from_food_id IS NULL;

COMMIT;
