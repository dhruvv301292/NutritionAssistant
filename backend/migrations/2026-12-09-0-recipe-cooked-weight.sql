-- Recipe weighed after cooking. recipes.cooked_weight is the whole finished
-- batch as the user weighed it (g, or ml for drinks); when set it is the
-- batch size and the ingredients' cooking ratios are ignored. NULL = the
-- batch is estimated from the ratios, as before.
--
-- Additive and nullable: the running backend ignores the column. Deploy the
-- new backend after it.
BEGIN;

ALTER TABLE recipes
  ADD COLUMN cooked_weight numeric(10,3) CHECK (cooked_weight > 0);

COMMIT;
