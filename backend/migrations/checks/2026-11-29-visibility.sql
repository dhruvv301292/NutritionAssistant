-- TestSearchHidesSharedWhenUserHasCopy
-- Run against a dev DB with users 1 and 2:
--   psql -d nutrichat_dev -f backend/migrations/checks/2026-11-29-visibility.sql
-- Expected: user 1 sees only the personal copy; user 2 sees only the shared row.
BEGIN;
INSERT INTO foods (id, name, calories, protein, carbs, fat, fiber, sodium, unit, form, source)
VALUES (9001, 'Whey Protein', 400, 80, 10, 5, 0, 200, 'g', 'solid', 'llm');
INSERT INTO foods (id, name, calories, protein, carbs, fat, fiber, sodium, unit, form, source, owner_user_id, based_on_food_id)
VALUES (9002, 'Whey Protein', 387, 77, 10, 5, 0, 200, 'g', 'solid', 'user', 1, 9001);

PREPARE visible(int, text) AS
  SELECT f.id, coalesce(f.owner_user_id::text, 'shared') AS owner
  FROM foods f
  WHERE similarity(f.name, $2) > 0.3
    AND (f.owner_user_id IS NULL OR f.owner_user_id = $1)
    AND NOT (f.owner_user_id IS NULL AND EXISTS (
          SELECT 1 FROM foods c WHERE c.owner_user_id = $1 AND c.based_on_food_id = f.id))
  ORDER BY similarity(f.name, $2) DESC, (f.owner_user_id IS NOT NULL) DESC;

\echo user 1:
EXECUTE visible(1, 'whey protien');
\echo user 2:
EXECUTE visible(2, 'whey protien');
ROLLBACK;
