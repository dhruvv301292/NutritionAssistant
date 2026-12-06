package foods

import (
	"context"
	"errors"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var ErrNotFound = errors.New("food not found")

// ErrNotOwned is returned when a user tries to change a food that isn't
// theirs.
var ErrNotOwned = errors.New("food is not owned by this user")

// similarityThreshold is the minimum pg_trgm score a food name needs to
// count as a candidate match. 0.2 (an earlier value) was too permissive:
// generic multi-word queries like "chicken wings" would trigram-match an
// unrelated food like "Chicken Thigh, Raw" (0.33) just from sharing the
// word "chicken", which silently returned the wrong food AND prevented the
// external-database fallback from ever running for a food we don't have.
const similarityThreshold = 0.4

// brandHardThreshold is the minimum brand-name trigram similarity required
// to accept a candidate when the query specifies a brand. This is a hard
// filter, separate from and stricter than the overall name similarity:
// "protein shake" alone is expected to fuzzy-match across many brands, but
// once a brand is specified, a different brand must never pass ("optimum
// nutrition" vs "quest" scores far below this). See searchQuery/matcher.go.
const brandHardThreshold = 0.6

// brandAmbiguousLow/High bound the zone where brand similarity is neither a
// confident match nor a confident non-match — e.g. an abbreviation or minor
// misspelling. Candidates whose brand score falls in this band are resolved
// by an LLM verifier (see Matcher.resolveItem) instead of being silently
// accepted or rejected by the trigram score alone.
const brandAmbiguousLow = 0.4
const brandAmbiguousHigh = brandHardThreshold

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

// foodColumns is the SELECT list every query scans with scanFood.
const foodColumns = `f.id, f.name, f.brand, f.calories, f.protein, f.carbs, f.fat, f.fiber, f.sodium,
	f.form, f.unit, f.unit_quantity, f.serving_size, f.piece_size, f.source, f.owner_user_id, f.based_on_food_id,
	f.cooked_from_food_id, f.cooked_yield, f.is_recipe, f.batch_size`

// visibleTo restricts foods f to what user $1 may log: shared foods plus
// their own, hiding any shared food they have a personal copy of (the copy
// wins). See migrations/checks/2026-11-29-visibility.sql.
const visibleTo = `(f.owner_user_id IS NULL OR f.owner_user_id = $1)
	AND NOT (f.owner_user_id IS NULL AND EXISTS (
		SELECT 1 FROM foods c WHERE c.owner_user_id = $1 AND c.based_on_food_id = f.id))`

func foodDest(f *nutrition.Food) []any {
	return []any{&f.ID, &f.Name, &f.Brand, &f.Calories, &f.Protein, &f.Carbs, &f.Fat, &f.Fiber, &f.Sodium,
		&f.Form, &f.Unit, &f.UnitQuantity, &f.ServingSize, &f.PieceSize, &f.Source, &f.OwnerUserID, &f.BasedOnFoodID,
		&f.CookedFromFoodID, &f.CookedYield, &f.IsRecipe, &f.BatchSize}
}

func collectFoods(rows pgx.Rows) ([]nutrition.Food, error) {
	defer rows.Close()
	result := []nutrition.Food{}
	for rows.Next() {
		var f nutrition.Food
		if err := rows.Scan(foodDest(&f)...); err != nil {
			return nil, err
		}
		result = append(result, f)
	}
	return result, rows.Err()
}

type ScoredFood struct {
	Food       nutrition.Food
	Similarity float64
	// BrandSimilarity and NameSimilarity (the product name alone) are only
	// meaningful when the query specified a brand (see SearchBranded).
	BrandSimilarity float64
	NameSimilarity  float64
}

// SearchWithScore is the brand-agnostic candidate search over foods visible
// to userID: trigram similarity on name. At equal similarity the user's own
// food ranks first. excludeRecipes leaves out recipe foods (recipe
// ingredients cannot be recipes). A recipe food whose recipe was deleted is
// hidden (past meals still reference it by id).
func (r *Repository) SearchWithScore(ctx context.Context, userID int, query string, excludeRecipes bool) ([]ScoredFood, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT `+foodColumns+`, similarity(f.name, $2)
		FROM foods f
		WHERE similarity(f.name, $2) > $3 AND f.cooked_from_food_id IS NULL AND NOT (f.is_recipe AND $4) AND (NOT f.is_recipe OR EXISTS (SELECT 1 FROM recipes rc WHERE rc.food_id = f.id)) AND `+visibleTo+`
		ORDER BY similarity(f.name, $2) DESC, (f.owner_user_id IS NOT NULL) DESC
	`, userID, query, similarityThreshold, excludeRecipes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := []ScoredFood{}
	for rows.Next() {
		var sf ScoredFood
		if err := rows.Scan(append(foodDest(&sf.Food), &sf.Similarity)...); err != nil {
			return nil, err
		}
		result = append(result, sf)
	}
	return result, rows.Err()
}

// SearchBranded is the two-stage retrieval used when the query specifies a
// brand: candidate generation via combined trigram similarity over
// "brand name" (fast, typo-forgiving), paired with the brand-only
// similarity scored separately so the caller can apply it as a hard filter.
// Candidates are NOT filtered by brandHardThreshold here — accept/reject/
// verify decisions belong to the caller (Matcher). Only foods visible to
// userID are considered; excludeRecipes also leaves out recipe foods.
func (r *Repository) SearchBranded(ctx context.Context, userID int, brand, productName string, excludeRecipes bool) ([]ScoredFood, error) {
	combined := brand + " " + productName
	rows, err := r.pool.Query(ctx, `
		SELECT `+foodColumns+`,
		       similarity(coalesce(f.brand, '') || ' ' || f.name, $2) AS combined_sim,
		       similarity(coalesce(f.brand, ''), $3) AS brand_sim,
		       similarity(f.name, $5) AS name_sim
		FROM foods f
		WHERE similarity(coalesce(f.brand, '') || ' ' || f.name, $2) > $4 AND f.cooked_from_food_id IS NULL
			AND NOT (f.is_recipe AND $6) AND (NOT f.is_recipe OR EXISTS (SELECT 1 FROM recipes rc WHERE rc.food_id = f.id)) AND `+visibleTo+`
		ORDER BY combined_sim DESC, (f.owner_user_id IS NOT NULL) DESC
		LIMIT 10
	`, userID, combined, brand, similarityThreshold, productName, excludeRecipes)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := []ScoredFood{}
	for rows.Next() {
		var sf ScoredFood
		if err := rows.Scan(append(foodDest(&sf.Food), &sf.Similarity, &sf.BrandSimilarity, &sf.NameSimilarity)...); err != nil {
			return nil, err
		}
		result = append(result, sf)
	}
	return result, rows.Err()
}

func (r *Repository) GetByID(ctx context.Context, id int) (nutrition.Food, error) {
	var f nutrition.Food
	err := r.pool.QueryRow(ctx, `SELECT `+foodColumns+` FROM foods f WHERE f.id = $1`, id).Scan(foodDest(&f)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotFound
	}
	if err != nil {
		return nutrition.Food{}, err
	}
	return f, nil
}

// GetForUser returns the user's personal copy of food id when they have
// one (their corrected values), otherwise food id itself. Logged meals keep
// pointing at the food they were logged with, so this is how a correction
// reaches meals logged before it.
func (r *Repository) GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error) {
	var f nutrition.Food
	err := r.pool.QueryRow(ctx, `SELECT `+foodColumns+` FROM foods f WHERE f.id = COALESCE(
		(SELECT c.id FROM foods c WHERE c.owner_user_id = $1 AND c.based_on_food_id = $2), $2)`,
		userID, id).Scan(foodDest(&f)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotFound
	}
	if err != nil {
		return nutrition.Food{}, err
	}
	return f, nil
}

// InsertShared saves an unedited draft (AI or external) as a shared food.
// If a shared food with the same brand and name already exists (e.g. two
// concurrent first-time logs), the existing row is returned unchanged.
func (r *Repository) InsertShared(ctx context.Context, f nutrition.Food) (nutrition.Food, error) {
	out, _, err := r.InsertSharedFromUser(ctx, f)
	return out, err
}

// InsertSharedFromUser is InsertShared that also reports whether the row
// was inserted (false: a shared food with that brand and name already
// existed and is returned unchanged). Recipe ingredients use it to save a
// user's branded food globally, with source 'user' when the values are
// theirs.
func (r *Repository) InsertSharedFromUser(ctx context.Context, f nutrition.Food) (nutrition.Food, bool, error) {
	var out nutrition.Food
	var inserted bool
	err := r.pool.QueryRow(ctx, `
		INSERT INTO foods AS f (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity, serving_size, piece_size, source)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 100, $11, $12, $13)
		ON CONFLICT (brand, name) WHERE owner_user_id IS NULL DO UPDATE SET name = f.name
		RETURNING `+foodColumns+`, (xmax = 0)`,
		f.Name, f.Brand, f.Calories, f.Protein, f.Carbs, f.Fat, f.Fiber, f.Sodium,
		f.Form, nutrition.UnitForForm(f.Form), f.ServingSize, f.PieceSize, f.Source,
	).Scan(append(foodDest(&out), &inserted)...)
	return out, inserted, err
}

// UpsertCopy creates userID's personal copy of shared food baseFoodID (name
// and brand copied from it), or updates the copy if one already exists.
func (r *Repository) UpsertCopy(ctx context.Context, userID, baseFoodID int, v Values) (nutrition.Food, error) {
	var out nutrition.Food
	err := r.pool.QueryRow(ctx, `
		INSERT INTO foods AS f (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity,
		                        serving_size, piece_size, source, owner_user_id, based_on_food_id)
		SELECT b.name, b.brand, $3, $4, $5, $6, $7, $8, $9, $10, 100, $11, $12, 'user', $1, b.id
		FROM foods b WHERE b.id = $2 AND b.owner_user_id IS NULL
		ON CONFLICT (owner_user_id, based_on_food_id) WHERE based_on_food_id IS NOT NULL DO UPDATE SET
			calories = EXCLUDED.calories, protein = EXCLUDED.protein, carbs = EXCLUDED.carbs, fat = EXCLUDED.fat,
			fiber = EXCLUDED.fiber, sodium = EXCLUDED.sodium, form = EXCLUDED.form, unit = EXCLUDED.unit,
			serving_size = EXCLUDED.serving_size, piece_size = EXCLUDED.piece_size
		RETURNING `+foodColumns,
		append([]any{userID, baseFoodID}, v.args()...)...,
	).Scan(foodDest(&out)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotFound
	}
	return out, err
}

// InsertUserOnly saves a personal food with no shared base (an AI draft the
// user corrected before it was ever saved). Saving the same brand+name
// again for that user updates it.
func (r *Repository) InsertUserOnly(ctx context.Context, userID int, name string, brand *string, v Values) (nutrition.Food, error) {
	var out nutrition.Food
	err := r.pool.QueryRow(ctx, `
		INSERT INTO foods AS f (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity,
		                        serving_size, piece_size, source, owner_user_id)
		VALUES ($2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 100, $12, $13, 'user', $1)
		ON CONFLICT (owner_user_id, brand, name) WHERE owner_user_id IS NOT NULL AND based_on_food_id IS NULL AND cooked_from_food_id IS NULL AND NOT is_recipe DO UPDATE SET
			calories = EXCLUDED.calories, protein = EXCLUDED.protein, carbs = EXCLUDED.carbs, fat = EXCLUDED.fat,
			fiber = EXCLUDED.fiber, sodium = EXCLUDED.sodium, form = EXCLUDED.form, unit = EXCLUDED.unit,
			serving_size = EXCLUDED.serving_size, piece_size = EXCLUDED.piece_size
		RETURNING `+foodColumns,
		append([]any{userID, name, brand}, v.args()...)...,
	).Scan(foodDest(&out)...)
	return out, err
}

// UpdateOwned changes the values of a food userID owns, in place.
func (r *Repository) UpdateOwned(ctx context.Context, userID, foodID int, v Values) (nutrition.Food, error) {
	var out nutrition.Food
	err := r.pool.QueryRow(ctx, `
		UPDATE foods AS f SET calories = $3, protein = $4, carbs = $5, fat = $6, fiber = $7, sodium = $8,
			form = $9, unit = $10, serving_size = $11, piece_size = $12
		WHERE f.id = $2 AND f.owner_user_id = $1
		RETURNING `+foodColumns,
		append([]any{userID, foodID}, v.args()...)...,
	).Scan(foodDest(&out)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotOwned
	}
	return out, err
}

// GetCookedVersion returns userID's cooked version of raw food rawID, or
// ErrNotFound.
func (r *Repository) GetCookedVersion(ctx context.Context, userID, rawID int) (nutrition.Food, error) {
	var f nutrition.Food
	err := r.pool.QueryRow(ctx, `SELECT `+foodColumns+` FROM foods f
		WHERE f.owner_user_id = $1 AND f.cooked_from_food_id = $2`, userID, rawID).Scan(foodDest(&f)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotFound
	}
	return f, err
}

// cookedValues sets a cooked version f's nutrients from raw row r divided
// by yield (a SQL expression).
func cookedValues(yield string) string {
	return `calories = r.calories / ` + yield + `, protein = r.protein / ` + yield +
		`, carbs = r.carbs / ` + yield + `, fat = r.fat / ` + yield +
		`, fiber = r.fiber / ` + yield + `, sodium = r.sodium / ` + yield
}

// UpsertCookedVersion creates userID's cooked version of their raw food
// (named "<raw> (cooked)", per-100 g = raw / yield, no serving or piece
// size). If one already exists it is returned unchanged.
func (r *Repository) UpsertCookedVersion(ctx context.Context, userID int, raw nutrition.Food, yield float64) (nutrition.Food, error) {
	var out nutrition.Food
	err := r.pool.QueryRow(ctx, `
		WITH y AS (SELECT $3::numeric(6,3) AS v)
		INSERT INTO foods AS f (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity,
		                        source, owner_user_id, cooked_from_food_id, cooked_yield)
		SELECT b.name || ' (cooked)', b.brand, b.calories / y.v, b.protein / y.v, b.carbs / y.v, b.fat / y.v,
		       b.fiber / y.v, b.sodium / y.v, 'solid', 'g', 100, 'user', $1, b.id, y.v
		FROM foods b, y WHERE b.id = $2 AND b.owner_user_id = $1
		ON CONFLICT (owner_user_id, cooked_from_food_id) WHERE cooked_from_food_id IS NOT NULL DO UPDATE SET name = f.name
		RETURNING `+foodColumns, userID, raw.ID, yield).Scan(foodDest(&out)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotOwned
	}
	return out, err
}

// SetCookedYield changes the ratio of userID's cooked version cookedID and
// recomputes its values from its raw food.
func (r *Repository) SetCookedYield(ctx context.Context, userID, cookedID int, yield float64) (nutrition.Food, error) {
	var out nutrition.Food
	err := r.pool.QueryRow(ctx, `
		UPDATE foods AS f SET cooked_yield = $3::numeric(6,3), `+cookedValues("$3::numeric(6,3)")+`
		FROM foods r WHERE f.id = $2 AND f.owner_user_id = $1 AND r.id = f.cooked_from_food_id
		RETURNING `+foodColumns, userID, cookedID, yield).Scan(foodDest(&out)...)
	if errors.Is(err, pgx.ErrNoRows) {
		return nutrition.Food{}, ErrNotOwned
	}
	return out, err
}

// SyncCookedVersion recomputes userID's cooked version of rawID (if any)
// after the raw food's values changed.
func (r *Repository) SyncCookedVersion(ctx context.Context, userID, rawID int) error {
	_, err := r.pool.Exec(ctx, `
		UPDATE foods AS f SET `+cookedValues("f.cooked_yield")+`
		FROM foods r WHERE f.owner_user_id = $1 AND f.cooked_from_food_id = $2 AND r.id = $2`, userID, rawID)
	return err
}
