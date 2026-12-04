-- Run after the cooked-versions backend is deployed (see
-- 2026-12-04-0-cooked-versions.sql): only foods_user_only_raw_key remains,
-- so a cooked version may share a name with a user-only food.
DROP INDEX IF EXISTS foods_user_only_key;
