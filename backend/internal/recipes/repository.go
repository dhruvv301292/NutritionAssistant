package recipes

import (
	"context"
	"errors"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
}

func NewRepository(pool *pgxpool.Pool) *Repository {
	return &Repository{pool: pool}
}

// querier is satisfied by both the pool and a transaction.
type querier interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

func (r *Repository) inTx(ctx context.Context, fn func(pgx.Tx) error) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func mapTitleErr(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "23505" &&
		(pg.ConstraintName == "recipes_user_title_key" || pg.ConstraintName == "foods_user_only_raw_key") {
		return ErrTitleTaken
	}
	return err
}

// Create saves a recipe and its linked personal food in one transaction and
// returns the recipe id.
// servingSize nil means the default (DefaultServingSize).
func (r *Repository) Create(ctx context.Context, userID int, title, form string, servingSize, cookedWeight *float64, rows []IngredientRow) (int, error) {
	if len(rows) == 0 {
		return 0, ErrEmptyRecipe
	}
	var id int
	err := r.inTx(ctx, func(tx pgx.Tx) error {
		var foodID int
		if err := tx.QueryRow(ctx, `
			INSERT INTO foods (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity, source, owner_user_id, is_recipe)
			VALUES ($1, NULL, 0, 0, 0, 0, 0, 0, $2, $3, 100, 'user', $4, true)
			RETURNING id`, title, form, nutrition.UnitForForm(form), userID).Scan(&foodID); err != nil {
			return mapTitleErr(err)
		}
		if err := tx.QueryRow(ctx, `
			INSERT INTO recipes (user_id, title, form, food_id, serving_size, cooked_weight) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
			userID, title, form, foodID, servingSize, cookedWeight).Scan(&id); err != nil {
			return mapTitleErr(err)
		}
		if err := insertIngredients(ctx, tx, id, rows); err != nil {
			return err
		}
		return syncFood(ctx, tx, id)
	})
	if err != nil {
		return 0, err
	}
	return id, nil
}

// Update replaces the recipe's title, form, serving size (nil = default) and
// ingredients and resyncs the linked food. ErrNotFound if the recipe is not
// userID's.
func (r *Repository) Update(ctx context.Context, userID, id int, title, form string, servingSize, cookedWeight *float64, rows []IngredientRow) error {
	if len(rows) == 0 {
		return ErrEmptyRecipe
	}
	return r.inTx(ctx, func(tx pgx.Tx) error {
		var foodID int
		err := tx.QueryRow(ctx, `
			UPDATE recipes SET title = $3, form = $4, serving_size = $5, cooked_weight = $6, updated_at = now()
			WHERE id = $2 AND user_id = $1 RETURNING food_id`, userID, id, title, form, servingSize, cookedWeight).Scan(&foodID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapTitleErr(err)
		}
		if _, err := tx.Exec(ctx, `UPDATE foods SET name = $2, form = $3, unit = $4 WHERE id = $1`,
			foodID, title, form, nutrition.UnitForForm(form)); err != nil {
			return mapTitleErr(err)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM recipe_ingredients WHERE recipe_id = $1`, id); err != nil {
			return err
		}
		if err := insertIngredients(ctx, tx, id, rows); err != nil {
			return err
		}
		return syncFood(ctx, tx, id)
	})
}

// Delete removes the recipe and its ingredients. The linked food stays so
// past meals keep working.
func (r *Repository) Delete(ctx context.Context, userID, id int) error {
	tag, err := r.pool.Exec(ctx, `DELETE FROM recipes WHERE id = $2 AND user_id = $1`, userID, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) Get(ctx context.Context, userID, id int) (Recipe, error) {
	var rec Recipe
	err := r.pool.QueryRow(ctx, `SELECT id, title, form, food_id, serving_size, cooked_weight FROM recipes WHERE id = $2 AND user_id = $1`,
		userID, id).Scan(&rec.ID, &rec.Title, &rec.Form, &rec.FoodID, &rec.chosenServing, &rec.CookedWeight)
	if errors.Is(err, pgx.ErrNoRows) {
		return Recipe{}, ErrNotFound
	}
	if err != nil {
		return Recipe{}, err
	}
	return fill(ctx, r.pool, rec)
}

// List returns userID's recipes, newest first.
func (r *Repository) List(ctx context.Context, userID int) ([]Recipe, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, title, form, food_id, serving_size, cooked_weight FROM recipes WHERE user_id = $1 ORDER BY created_at DESC, id DESC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []Recipe{}
	for rows.Next() {
		var rec Recipe
		if err := rows.Scan(&rec.ID, &rec.Title, &rec.Form, &rec.FoodID, &rec.chosenServing, &rec.CookedWeight); err != nil {
			return nil, err
		}
		list = append(list, rec)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	for i := range list {
		if list[i], err = fill(ctx, r.pool, list[i]); err != nil {
			return nil, err
		}
	}
	return list, nil
}

// SyncForFood recomputes the linked food of every recipe of userID that has
// an ingredient on foodID.
func (r *Repository) SyncForFood(ctx context.Context, userID, foodID int) error {
	return r.inTx(ctx, func(tx pgx.Tx) error { return syncForFood(ctx, tx, userID, foodID) })
}

// Repoint moves userID's ingredient lines from a shared food to their
// personal copy of it, then resyncs those recipes.
func (r *Repository) Repoint(ctx context.Context, userID, fromFoodID, toFoodID int) error {
	return r.inTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `
			UPDATE recipe_ingredients ri SET food_id = $3
			FROM recipes r
			WHERE ri.recipe_id = r.id AND r.user_id = $1 AND ri.food_id = $2`, userID, fromFoodID, toFoodID); err != nil {
			return err
		}
		return syncForFood(ctx, tx, userID, toFoodID)
	})
}

func syncForFood(ctx context.Context, q querier, userID, foodID int) error {
	rows, err := q.Query(ctx, `
		SELECT DISTINCT r.id FROM recipes r JOIN recipe_ingredients ri ON ri.recipe_id = r.id
		WHERE r.user_id = $1 AND ri.food_id = $2 ORDER BY r.id`, userID, foodID)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int])
	if err != nil {
		return err
	}
	for _, id := range ids {
		if err := syncFood(ctx, q, id); err != nil {
			return err
		}
	}
	return nil
}

func insertIngredients(ctx context.Context, q querier, recipeID int, rows []IngredientRow) error {
	for i, row := range rows {
		if _, err := q.Exec(ctx, `
			INSERT INTO recipe_ingredients (recipe_id, food_id, quantity, cooked_yield, position, entered_quantity, entered_unit)
			VALUES ($1, $2, $3, $4, $5, $6, $7)`,
			recipeID, row.FoodID, row.Quantity, row.CookedYield, i, row.EnteredQuantity, row.EnteredUnit); err != nil {
			return err
		}
	}
	return nil
}

func loadIngredients(ctx context.Context, q querier, recipeID int) ([]Ingredient, error) {
	rows, err := q.Query(ctx, `
		SELECT `+foods.FoodColumns+`, ri.quantity, ri.cooked_yield, ri.entered_quantity, ri.entered_unit
		FROM recipe_ingredients ri JOIN foods f ON f.id = ri.food_id
		WHERE ri.recipe_id = $1 ORDER BY ri.position`, recipeID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ings := []Ingredient{}
	for rows.Next() {
		var ing Ingredient
		if err := rows.Scan(append(foods.FoodDest(&ing.Food),
			&ing.Quantity, &ing.CookedYield, &ing.EnteredQuantity, &ing.EnteredUnit)...); err != nil {
			return nil, err
		}
		ings = append(ings, ing)
	}
	return ings, rows.Err()
}

// fill loads the ingredients and computed values into rec.
func fill(ctx context.Context, q querier, rec Recipe) (Recipe, error) {
	ings, err := loadIngredients(ctx, q, rec.ID)
	if err != nil {
		return Recipe{}, err
	}
	rec.Ingredients = ings
	if len(ings) > 0 {
		if rec.Per100, rec.BatchSize, err = Per100(ings, rec.CookedWeight); err != nil {
			return Recipe{}, err
		}
	}
	rec.ServingSize = effectiveServing(rec.Form, rec.BatchSize, rec.chosenServing)
	return rec, nil
}

// syncFood recomputes the recipe's per-100 values in Go and writes them to
// its linked food, with batch_size = batch size and serving_size = the
// serving in effect.
func syncFood(ctx context.Context, q querier, recipeID int) error {
	rec := Recipe{ID: recipeID}
	if err := q.QueryRow(ctx, `SELECT form, food_id, serving_size, cooked_weight FROM recipes WHERE id = $1`, recipeID).Scan(
		&rec.Form, &rec.FoodID, &rec.chosenServing, &rec.CookedWeight); err != nil {
		return err
	}
	ings, err := loadIngredients(ctx, q, recipeID)
	if err != nil {
		return err
	}
	per100, size, err := Per100(ings, rec.CookedWeight)
	if err != nil {
		return err
	}
	_, err = q.Exec(ctx, `
		UPDATE foods SET calories = $2, protein = $3, carbs = $4, fat = $5, fiber = $6, sodium = $7,
			serving_size = $8, batch_size = $9, form = $10, unit = $11
		WHERE id = $1`, rec.FoodID, per100.Calories, per100.Protein, per100.Carbs, per100.Fat, per100.Fiber, per100.Sodium,
		effectiveServing(rec.Form, size, rec.chosenServing), size, rec.Form, nutrition.UnitForForm(rec.Form))
	return err
}
