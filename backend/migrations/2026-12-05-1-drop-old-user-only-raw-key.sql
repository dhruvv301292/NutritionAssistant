-- Run after the recipes backend is deployed (see 2026-12-05-0-recipes.sql):
-- only foods_user_only_recipe_key remains, so a recipe food may share a
-- name with a user-only food.
DROP INDEX IF EXISTS foods_user_only_raw_key;
