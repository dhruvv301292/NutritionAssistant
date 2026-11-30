-- Baseline: production schema as of 2026-11-29, reconstructed from
-- information_schema (the repo had no migrations before this). Used to
-- build a local dev database; already applied in production.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE users (
  id serial PRIMARY KEY,
  google_sub text UNIQUE,
  email text NOT NULL UNIQUE,
  name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  apple_sub text UNIQUE
);

CREATE TABLE user_goals (
  user_id integer PRIMARY KEY REFERENCES users(id),
  calorie_goal integer NOT NULL DEFAULT 2200,
  protein_goal integer NOT NULL DEFAULT 140,
  carb_goal integer NOT NULL DEFAULT 250,
  fat_goal integer NOT NULL DEFAULT 70,
  fiber_goal integer NOT NULL DEFAULT 30,
  updated_at timestamptz NOT NULL DEFAULT now(),
  tracked_macros text[] NOT NULL DEFAULT ARRAY['protein','carbs','fat','fiber'],
  sodium_goal integer NOT NULL DEFAULT 1800
);

CREATE TABLE foods (
  id serial PRIMARY KEY,
  name text NOT NULL,
  calories numeric(10,4) NOT NULL,
  protein numeric(10,4) NOT NULL,
  carbs numeric(10,4) NOT NULL,
  fat numeric(10,4) NOT NULL,
  fiber numeric(10,4) NOT NULL,
  sodium numeric(10,4) NOT NULL,
  unit text NOT NULL,
  unit_quantity numeric(10,4) NOT NULL CHECK (unit_quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  grams_per_unit numeric(10,4),
  brand text,
  UNIQUE (brand, name)
);
CREATE INDEX foods_brand_trgm_idx ON foods USING gin (brand gin_trgm_ops);

CREATE TABLE meal_logs (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id),
  logged_at timestamptz NOT NULL DEFAULT now(),
  slot text NOT NULL DEFAULT 'snack' CHECK (slot IN ('breakfast','lunch','dinner','snack')),
  title text
);

CREATE TABLE meal_log_items (
  id serial PRIMARY KEY,
  meal_log_id integer NOT NULL REFERENCES meal_logs(id) ON DELETE CASCADE,
  food_id integer NOT NULL REFERENCES foods(id),
  quantity numeric(10,4) NOT NULL CHECK (quantity > 0),
  unit text NOT NULL
);
