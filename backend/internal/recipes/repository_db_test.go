package recipes

import (
	"context"
	"errors"
	"math"
	"os"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"github.com/jackc/pgx/v5/pgxpool"
)

// DB tests: skipped unless TEST_DATABASE_URL is set; they TRUNCATE foods and
// recipe tables, so never point it at production. Users 1 and 2 must exist.
type fixture struct {
	r     *Repository
	foods *foods.Repository
	pool  *pgxpool.Pool
}

func newFixture(t *testing.T) fixture {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL not set")
	}
	pool, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	if _, err := pool.Exec(context.Background(),
		`TRUNCATE recipe_ingredients, recipes, meal_log_items, meal_logs, foods RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	return fixture{r: NewRepository(pool), foods: foods.NewRepository(pool), pool: pool}
}

func (f fixture) shared(t *testing.T, name string, cal float64, form string) nutrition.Food {
	t.Helper()
	food, err := f.foods.InsertShared(context.Background(), nutrition.Food{
		Name: name, Calories: cal, Protein: cal / 10, Form: form, Source: "llm"})
	if err != nil {
		t.Fatal(err)
	}
	return food
}

func ptr(v float64) *float64 { return &v }

func near(a, b, tol float64) bool { return math.Abs(a-b) <= tol }

// specRows is the spec example: 500 g chicken x0.75 + 200 g rice x3.0 + 15 g
// oil = 990 g batch.
func (f fixture) specRows(t *testing.T) []IngredientRow {
	chicken := f.shared(t, "Chicken raw", 139.5, nutrition.FormSolid)
	rice := f.shared(t, "Rice dry", 360, nutrition.FormSolid)
	oil := f.shared(t, "Oil", 884, nutrition.FormSolid)
	return []IngredientRow{
		{FoodID: chicken.ID, Quantity: 500, CookedYield: ptr(0.75)},
		{FoodID: rice.ID, Quantity: 200, CookedYield: ptr(3.0)},
		{FoodID: oil.ID, Quantity: 15},
	}
}

func (f fixture) linked(t *testing.T, foodID int) nutrition.Food {
	t.Helper()
	got, err := f.foods.GetByID(context.Background(), foodID)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestDB_CreateRecipeSyncsLinkedFood(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	id, err := f.r.Create(ctx, 1, "Chicken rice bowl", nutrition.FormSolid, nil, nil, f.specRows(t))
	if err != nil {
		t.Fatal(err)
	}
	rec, err := f.r.Get(ctx, 1, id)
	if err != nil {
		t.Fatal(err)
	}
	food := f.linked(t, rec.FoodID)
	if !near(food.Calories, 156.6, 0.05) {
		t.Errorf("linked calories = %v, want ~156.6", food.Calories)
	}
	if food.ServingSize == nil || *food.ServingSize != 100 || food.BatchSize == nil || *food.BatchSize != 990 {
		t.Errorf("serving_size = %v, batch_size = %v; want 100 (solid default), 990", food.ServingSize, food.BatchSize)
	}
	if !food.IsRecipe || food.Source != "user" || food.Name != "Chicken rice bowl" || food.Unit != "g" ||
		food.Brand != nil || food.OwnerUserID == nil || *food.OwnerUserID != 1 || food.UnitQuantity != 100 {
		t.Errorf("linked food wrong: %+v", food)
	}
	if rec.BatchSize != 990 || !near(rec.Per100.Calories, food.Calories, 0.001) || len(rec.Ingredients) != 3 {
		t.Errorf("recipe wrong: %+v", rec)
	}
	if _, err := f.r.Create(ctx, 1, "Empty", nutrition.FormSolid, nil, nil, nil); !errors.Is(err, ErrEmptyRecipe) {
		t.Errorf("empty create: err = %v, want ErrEmptyRecipe", err)
	}
}

func TestDB_UpdateRecipeRenamesAndResyncs(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rows := f.specRows(t)
	id, _ := f.r.Create(ctx, 1, "Bowl", nutrition.FormSolid, nil, nil, rows)
	before, _ := f.r.Get(ctx, 1, id)

	// Drop the oil, switch to liquid, rename.
	if err := f.r.Update(ctx, 1, id, "Rice soup", nutrition.FormLiquid, nil, nil, rows[:2]); err != nil {
		t.Fatal(err)
	}
	rec, err := f.r.Get(ctx, 1, id)
	if err != nil {
		t.Fatal(err)
	}
	food := f.linked(t, rec.FoodID)
	if rec.FoodID != before.FoodID || food.Name != "Rice soup" || food.Form != "liquid" || food.Unit != "ml" {
		t.Errorf("linked food not renamed/switched: %+v", food)
	}
	if food.ServingSize == nil || *food.ServingSize != 975 || food.BatchSize == nil || *food.BatchSize != 975 ||
		len(rec.Ingredients) != 2 || rec.ServingSize != 975 {
		t.Errorf("serving_size = %v, batch_size = %v, recipe serving = %v, ingredients = %d; want 975 (liquid default = batch), 975, 975, 2",
			food.ServingSize, food.BatchSize, rec.ServingSize, len(rec.Ingredients))
	}
	if err := f.r.Update(ctx, 1, id, "Rice soup", nutrition.FormLiquid, nil, nil, nil); !errors.Is(err, ErrEmptyRecipe) {
		t.Errorf("empty update: err = %v, want ErrEmptyRecipe", err)
	}
	if again, _ := f.r.Get(ctx, 1, id); len(again.Ingredients) != 2 {
		t.Error("failed update changed ingredients")
	}
}

func TestDB_RecipeOfOtherUserNotFound(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rows := f.specRows(t)
	id, _ := f.r.Create(ctx, 1, "Bowl", nutrition.FormSolid, nil, nil, rows)
	if _, err := f.r.Get(ctx, 2, id); !errors.Is(err, ErrNotFound) {
		t.Errorf("Get: %v", err)
	}
	if err := f.r.Update(ctx, 2, id, "Mine now", nutrition.FormSolid, nil, nil, rows); !errors.Is(err, ErrNotFound) {
		t.Errorf("Update: %v", err)
	}
	if err := f.r.Delete(ctx, 2, id); !errors.Is(err, ErrNotFound) {
		t.Errorf("Delete: %v", err)
	}
	if list, _ := f.r.List(ctx, 2); len(list) != 0 {
		t.Errorf("user 2 list = %v", list)
	}
	if rec, err := f.r.Get(ctx, 1, id); err != nil || rec.Title != "Bowl" {
		t.Errorf("owner's recipe changed: %+v %v", rec, err)
	}
}

func TestDB_SyncForFoodOnlyTouchesThatUser(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rice1, err := f.foods.InsertUserOnly(ctx, 1, "My rice", nil, foods.Values{Form: nutrition.FormSolid, Per100: nutrition.Nutrition{Calories: 100}})
	if err != nil {
		t.Fatal(err)
	}
	rice2 := f.shared(t, "Other rice", 100, nutrition.FormSolid)
	id1, _ := f.r.Create(ctx, 1, "R1", nutrition.FormSolid, nil, nil, []IngredientRow{{FoodID: rice1.ID, Quantity: 100}})
	id2, _ := f.r.Create(ctx, 2, "R2", nutrition.FormSolid, nil, nil, []IngredientRow{{FoodID: rice2.ID, Quantity: 100}})
	r1, _ := f.r.Get(ctx, 1, id1)
	r2, _ := f.r.Get(ctx, 2, id2)

	for _, id := range []int{rice1.ID, rice2.ID} {
		if _, err := f.pool.Exec(ctx, `UPDATE foods SET calories = 200 WHERE id = $1`, id); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.r.SyncForFood(ctx, 1, rice1.ID); err != nil {
		t.Fatal(err)
	}
	if got := f.linked(t, r1.FoodID).Calories; !near(got, 200, 0.001) {
		t.Errorf("user 1 linked calories = %v, want 200", got)
	}
	if got := f.linked(t, r2.FoodID).Calories; !near(got, 100, 0.001) {
		t.Errorf("user 2 linked calories = %v, want unchanged 100", got)
	}
	// Asking to sync user 1 for user 2's food touches nothing.
	if err := f.r.SyncForFood(ctx, 1, rice2.ID); err != nil {
		t.Fatal(err)
	}
	if got := f.linked(t, r2.FoodID).Calories; !near(got, 100, 0.001) {
		t.Errorf("user 2 linked calories = %v, want unchanged 100", got)
	}
}

func TestDB_RepointToCopy(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rice := f.shared(t, "Rice", 100, nutrition.FormSolid)
	id1, _ := f.r.Create(ctx, 1, "R1", nutrition.FormSolid, nil, nil, []IngredientRow{{FoodID: rice.ID, Quantity: 100}})
	id2, _ := f.r.Create(ctx, 2, "R2", nutrition.FormSolid, nil, nil, []IngredientRow{{FoodID: rice.ID, Quantity: 100}})
	cp, err := f.foods.UpsertCopy(ctx, 1, rice.ID, foods.Values{Form: nutrition.FormSolid, Per100: nutrition.Nutrition{Calories: 150}})
	if err != nil {
		t.Fatal(err)
	}
	if err := f.r.Repoint(ctx, 1, rice.ID, cp.ID); err != nil {
		t.Fatal(err)
	}
	r1, _ := f.r.Get(ctx, 1, id1)
	r2, _ := f.r.Get(ctx, 2, id2)
	if r1.Ingredients[0].Food.ID != cp.ID || !near(f.linked(t, r1.FoodID).Calories, 150, 0.001) {
		t.Errorf("user 1 not repointed: %+v", r1.Ingredients[0].Food)
	}
	if r2.Ingredients[0].Food.ID != rice.ID || !near(f.linked(t, r2.FoodID).Calories, 100, 0.001) {
		t.Errorf("user 2 changed: %+v", r2.Ingredients[0].Food)
	}
}

func TestDB_DuplicateTitleCaseInsensitive(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rows := f.specRows(t)
	id, err := f.r.Create(ctx, 1, "Chili", nutrition.FormSolid, nil, nil, rows)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.r.Create(ctx, 1, "CHILI", nutrition.FormSolid, nil, nil, rows); !errors.Is(err, ErrTitleTaken) {
		t.Errorf("create dup: %v", err)
	}
	if _, err := f.r.Create(ctx, 2, "chili", nutrition.FormSolid, nil, nil, rows); err != nil {
		t.Errorf("other user same title: %v", err)
	}
	id2, _ := f.r.Create(ctx, 1, "Stew", nutrition.FormSolid, nil, nil, rows)
	if err := f.r.Update(ctx, 1, id2, "chili", nutrition.FormSolid, nil, nil, rows); !errors.Is(err, ErrTitleTaken) {
		t.Errorf("update dup: %v", err)
	}
	if err := f.r.Update(ctx, 1, id, "Chili", nutrition.FormSolid, nil, nil, rows); err != nil {
		t.Errorf("update to own title: %v", err)
	}
	var n int
	f.pool.QueryRow(ctx, `SELECT count(*) FROM foods WHERE is_recipe AND owner_user_id = 1`).Scan(&n)
	if n != 2 {
		t.Errorf("user 1 recipe foods = %d, want 2 (failed creates must roll back)", n)
	}
}

func TestDB_DeleteKeepsLinkedFood(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	id, _ := f.r.Create(ctx, 1, "Bowl", nutrition.FormSolid, nil, nil, f.specRows(t))
	rec, _ := f.r.Get(ctx, 1, id)
	if err := f.r.Delete(ctx, 1, id); err != nil {
		t.Fatal(err)
	}
	if _, err := f.r.Get(ctx, 1, id); !errors.Is(err, ErrNotFound) {
		t.Errorf("Get after delete: %v", err)
	}
	if food := f.linked(t, rec.FoodID); !food.IsRecipe {
		t.Errorf("linked food lost is_recipe: %+v", food)
	}
	var n int
	f.pool.QueryRow(ctx, `SELECT count(*) FROM recipe_ingredients`).Scan(&n)
	if n != 0 {
		t.Errorf("ingredients left: %d", n)
	}
}

// Before migration 2026-12-05-1 the old foods_user_only_raw_key is still live
// and a recipe food clashing with a user-only food violates it.
func TestDB_TitleClashingWithUserFoodIsTitleTaken(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `CREATE UNIQUE INDEX foods_user_only_raw_key ON foods (owner_user_id, brand, name) NULLS NOT DISTINCT
		WHERE owner_user_id IS NOT NULL AND based_on_food_id IS NULL AND cooked_from_food_id IS NULL`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { f.pool.Exec(context.Background(), `DROP INDEX IF EXISTS foods_user_only_raw_key`) })
	if _, err := f.foods.InsertUserOnly(ctx, 1, "Protein latte", nil, foods.Values{Form: nutrition.FormLiquid}); err != nil {
		t.Fatal(err)
	}
	if _, err := f.r.Create(ctx, 1, "Protein latte", nutrition.FormLiquid, nil, nil, f.specRows(t)); !errors.Is(err, ErrTitleTaken) {
		t.Errorf("create: err = %v, want ErrTitleTaken", err)
	}
	id, err := f.r.Create(ctx, 1, "Other", nutrition.FormLiquid, nil, nil, f.specRows(t))
	if err != nil {
		t.Fatal(err)
	}
	if err := f.r.Update(ctx, 1, id, "Protein latte", nutrition.FormLiquid, nil, nil, f.specRows(t)); !errors.Is(err, ErrTitleTaken) {
		t.Errorf("update: err = %v, want ErrTitleTaken", err)
	}
}

func TestDB_RecipeServingSize(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rows := f.specRows(t) // 990 g batch

	check := func(name string, id int, wantServing, wantBatch float64) {
		t.Helper()
		rec, err := f.r.Get(ctx, 1, id)
		if err != nil {
			t.Fatal(err)
		}
		food := f.linked(t, rec.FoodID)
		if rec.ServingSize != wantServing || rec.BatchSize != wantBatch {
			t.Errorf("%s: recipe serving %v batch %v, want %v %v", name, rec.ServingSize, rec.BatchSize, wantServing, wantBatch)
		}
		if food.ServingSize == nil || *food.ServingSize != wantServing || food.BatchSize == nil || *food.BatchSize != wantBatch {
			t.Errorf("%s: food serving %v batch %v, want %v %v", name, food.ServingSize, food.BatchSize, wantServing, wantBatch)
		}
	}

	solid, err := f.r.Create(ctx, 1, "Solid default", nutrition.FormSolid, nil, nil, rows)
	if err != nil {
		t.Fatal(err)
	}
	check("solid default", solid, 100, 990)

	liquid, err := f.r.Create(ctx, 1, "Liquid default", nutrition.FormLiquid, nil, nil, rows)
	if err != nil {
		t.Fatal(err)
	}
	check("liquid default", liquid, 990, 990)

	explicit, err := f.r.Create(ctx, 1, "Explicit", nutrition.FormSolid, ptr(330), nil, rows)
	if err != nil {
		t.Fatal(err)
	}
	check("explicit", explicit, 330, 990)

	// The explicit serving survives a resync from an ingredient edit and is
	// replaced (or cleared to the default) on update.
	if err := f.r.SyncForFood(ctx, 1, rows[2].FoodID); err != nil {
		t.Fatal(err)
	}
	check("explicit after resync", explicit, 330, 990)
	if err := f.r.Update(ctx, 1, explicit, "Explicit", nutrition.FormLiquid, ptr(250), nil, rows[:2]); err != nil {
		t.Fatal(err)
	}
	check("explicit updated", explicit, 250, 975)
	if err := f.r.Update(ctx, 1, explicit, "Explicit", nutrition.FormLiquid, nil, nil, rows[:2]); err != nil {
		t.Fatal(err)
	}
	check("cleared to default", explicit, 975, 975)

	// A batch weighed after cooking is the batch size (ratios ignored), is
	// returned, kept by a resync, and cleared back to the ratio estimate.
	weighed, err := f.r.Create(ctx, 1, "Weighed", nutrition.FormSolid, nil, ptr(1100), rows)
	if err != nil {
		t.Fatal(err)
	}
	check("weighed", weighed, 100, 1100)
	if err := f.r.SyncForFood(ctx, 1, rows[2].FoodID); err != nil {
		t.Fatal(err)
	}
	check("weighed after resync", weighed, 100, 1100)
	if rec, _ := f.r.Get(ctx, 1, weighed); rec.CookedWeight == nil || *rec.CookedWeight != 1100 {
		t.Errorf("cooked weight = %v, want 1100", rec.CookedWeight)
	}
	if err := f.r.Update(ctx, 1, weighed, "Weighed", nutrition.FormSolid, nil, nil, rows); err != nil {
		t.Fatal(err)
	}
	check("weighed cleared", weighed, 100, 990)

	list, err := f.r.List(ctx, 1)
	if err != nil {
		t.Fatal(err)
	}
	for _, rec := range list {
		if rec.ID == solid && rec.ServingSize != 100 {
			t.Errorf("List serving = %v, want 100", rec.ServingSize)
		}
	}
}
