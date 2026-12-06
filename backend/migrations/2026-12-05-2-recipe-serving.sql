-- Recipe serving size (brief: .superpowers/sdd/2026-12-05-recipe-serving).
-- A recipe food's batch moves from serving_size to batch_size, and
-- serving_size becomes the recipe's serving: 100 g for solids by default,
-- the whole batch for liquids. recipes.serving_size is the user's chosen
-- serving (NULL = that default).
--
-- Additive: the old backend keeps running, but until the new one is live
-- it reads a solid recipe's "1 batch" as 100 g. Deploy right after.
BEGIN;

ALTER TABLE recipes
  ADD COLUMN serving_size numeric(10,3) CHECK (serving_size > 0);

ALTER TABLE foods
  ADD COLUMN batch_size numeric(10,3) CHECK (batch_size > 0),
  ADD CONSTRAINT foods_batch_size_only_recipe CHECK (batch_size IS NULL OR is_recipe);

UPDATE foods SET batch_size = serving_size WHERE is_recipe AND serving_size > 0;
UPDATE foods SET serving_size = 100 WHERE is_recipe AND form = 'solid';

UPDATE recipes r SET serving_size = f.serving_size
FROM foods f
WHERE f.id = r.food_id AND f.serving_size > 0;

COMMIT;
