-- Meals added to a past day from History: their time of day isn't known,
-- so the app shows them without a time. Additive; existing rows stay false.
ALTER TABLE meal_logs ADD COLUMN IF NOT EXISTS backdated boolean NOT NULL DEFAULT false;
