package foods

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"github.com/jackc/pgx/v5/pgxpool"
)

// These tests run against a real Postgres with the migrations applied and
// users 1 and 2 present (see backend/migrations). They are skipped unless
// TEST_DATABASE_URL is set, and they TRUNCATE foods/meal tables, so never
// point it at production.
func testRepo(t *testing.T) *Repository {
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
	if _, err := pool.Exec(context.Background(), `TRUNCATE meal_log_items, meal_logs, foods RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	return NewRepository(pool)
}

func whey() nutrition.Food {
	return nutrition.Food{Name: "Whey Protein", Calories: 400, Protein: 80, Carbs: 10, Fat: 5, Form: nutrition.FormSolid, Source: "llm"}
}

func TestDB_SearchHidesSharedWhenUserHasCopy(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	shared, err := r.InsertShared(ctx, whey())
	if err != nil {
		t.Fatal(err)
	}
	copyFood, err := r.UpsertCopy(ctx, 1, shared.ID, Values{Form: nutrition.FormSolid, Per100: nutrition.Nutrition{Calories: 387}})
	if err != nil {
		t.Fatal(err)
	}

	got1, _ := r.SearchWithScore(ctx, 1, "whey protien", false)
	if len(got1) != 1 || got1[0].Food.ID != copyFood.ID {
		t.Errorf("user 1 should see only their copy %d, got %+v", copyFood.ID, got1)
	}
	got2, _ := r.SearchWithScore(ctx, 2, "whey protien", false)
	if len(got2) != 1 || got2[0].Food.ID != shared.ID {
		t.Errorf("user 2 should see only the shared food %d, got %+v", shared.ID, got2)
	}
}

func TestDB_UpsertCopyTwiceKeepsOneRow(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	shared, _ := r.InsertShared(ctx, whey())
	first, _ := r.UpsertCopy(ctx, 1, shared.ID, Values{Form: nutrition.FormSolid, Per100: nutrition.Nutrition{Calories: 380}})
	second, err := r.UpsertCopy(ctx, 1, shared.ID, Values{Form: nutrition.FormSolid, Per100: nutrition.Nutrition{Calories: 390}})
	if err != nil {
		t.Fatal(err)
	}
	if first.ID != second.ID || second.Calories != 390 {
		t.Errorf("want same row updated to 390, got first %d second %d (%v kcal)", first.ID, second.ID, second.Calories)
	}
	if second.Name != "Whey Protein" || second.Source != "user" || second.BasedOnFoodID == nil || *second.BasedOnFoodID != shared.ID {
		t.Errorf("copy should keep name and point at base, got %+v", second)
	}
}

func TestDB_InsertSharedTwiceReturnsExisting(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	a, _ := r.InsertShared(ctx, whey())
	other := whey()
	other.Calories = 1
	b, err := r.InsertShared(ctx, other)
	if err != nil {
		t.Fatal(err)
	}
	if a.ID != b.ID || b.Calories != 400 {
		t.Errorf("want existing row %d unchanged, got %d with %v kcal", a.ID, b.ID, b.Calories)
	}
}

func TestDB_UpdateOwnedRejectsOtherUser(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	mine, _ := r.InsertUserOnly(ctx, 1, "Homemade Granola", nil, Values{Form: nutrition.FormSolid})
	if _, err := r.UpdateOwned(ctx, 2, mine.ID, Values{Form: nutrition.FormSolid}); err != ErrNotOwned {
		t.Errorf("err = %v, want ErrNotOwned", err)
	}
}

func TestDB_LiquidStoredInML(t *testing.T) {
	r := testRepo(t)
	coke := nutrition.Food{Name: "Diet Coke", Form: nutrition.FormLiquid, Source: "llm"}
	got, err := r.InsertShared(context.Background(), coke)
	if err != nil {
		t.Fatal(err)
	}
	if got.Unit != nutrition.UnitML || got.UnitQuantity != 100 {
		t.Errorf("want ml per 100, got %s per %v", got.Unit, got.UnitQuantity)
	}
}

func TestDB_GetForUserPrefersTheUsersCopy(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	shared, err := r.InsertShared(ctx, whey())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := r.UpsertCopy(ctx, 1, shared.ID, Values{Form: nutrition.FormSolid, Per100: nutrition.Nutrition{Calories: 387}}); err != nil {
		t.Fatal(err)
	}

	got1, err := r.GetForUser(ctx, 1, shared.ID)
	if err != nil || got1.Calories != 387 || got1.BasedOnFoodID == nil || *got1.BasedOnFoodID != shared.ID {
		t.Errorf("user 1 should get their copy (387 kcal), got %+v, %v", got1, err)
	}
	got2, err := r.GetForUser(ctx, 2, shared.ID)
	if err != nil || got2.ID != shared.ID || got2.Calories != 400 {
		t.Errorf("user 2 should get the shared food (400 kcal), got %+v, %v", got2, err)
	}
	if _, err := r.GetForUser(ctx, 1, 999999); err != ErrNotFound {
		t.Errorf("missing food: want ErrNotFound, got %v", err)
	}
}

func rawChicken(t *testing.T, r *Repository) nutrition.Food {
	t.Helper()
	serving := 112.0
	raw, err := r.InsertUserOnly(context.Background(), 1, "Ground Chicken", nil,
		Values{Form: nutrition.FormSolid, ServingSize: &serving, Per100: nutrition.Nutrition{Calories: 200, Protein: 20, Sodium: 80}})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func near(a, b float64) bool { return a-b < 0.01 && b-a < 0.01 }

func TestDB_UpsertCookedVersionCreatesLinkedFood(t *testing.T) {
	r := testRepo(t)
	raw := rawChicken(t, r)
	c, err := r.UpsertCookedVersion(context.Background(), 1, raw, 0.75)
	if err != nil {
		t.Fatal(err)
	}
	if c.Name != "Ground Chicken (cooked)" || !near(c.Calories, 266.67) || c.ServingSize != nil ||
		c.CookedFromFoodID == nil || *c.CookedFromFoodID != raw.ID || c.CookedYield == nil || *c.CookedYield != 0.75 ||
		c.OwnerUserID == nil || *c.OwnerUserID != 1 || c.Unit != nutrition.UnitG {
		t.Errorf("cooked version = %+v", c)
	}
}

func TestDB_UpsertCookedVersionIsIdempotent(t *testing.T) {
	r := testRepo(t)
	raw := rawChicken(t, r)
	a, err := r.UpsertCookedVersion(context.Background(), 1, raw, 0.75)
	if err != nil {
		t.Fatal(err)
	}
	b, err := r.UpsertCookedVersion(context.Background(), 1, raw, 0.75)
	if err != nil {
		t.Fatal(err)
	}
	if a.ID != b.ID {
		t.Errorf("second upsert made a new row: %d vs %d", a.ID, b.ID)
	}
}

func TestDB_SaveValuesResyncsCookedVersion(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	raw := rawChicken(t, r)
	if _, err := r.UpsertCookedVersion(ctx, 1, raw, 0.75); err != nil {
		t.Fatal(err)
	}
	s := NewService(r)
	_, err := s.SaveValues(ctx, 1, SaveValuesRequest{BaseFoodID: &raw.ID, Form: nutrition.FormSolid, ServingSize: 100,
		PerServing: nutrition.Nutrition{Calories: 240}})
	if err != nil {
		t.Fatal(err)
	}
	c, err := r.GetCookedVersion(ctx, 1, raw.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !near(c.Calories, 320) {
		t.Errorf("cooked calories = %v, want 320", c.Calories)
	}
}

func TestDB_SetCookedYieldRecomputes(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	raw := rawChicken(t, r)
	c, err := r.UpsertCookedVersion(ctx, 1, raw, 0.75)
	if err != nil {
		t.Fatal(err)
	}
	got, err := r.SetCookedYield(ctx, 1, c.ID, 0.8)
	if err != nil {
		t.Fatal(err)
	}
	if !near(got.Calories, 250) || *got.CookedYield != 0.8 {
		t.Errorf("after yield 0.8: calories %v yield %v, want 250 / 0.8", got.Calories, *got.CookedYield)
	}
	if _, err := r.SetCookedYield(ctx, 2, c.ID, 0.8); !errors.Is(err, ErrNotOwned) {
		t.Errorf("other user: err = %v, want ErrNotOwned", err)
	}
}

func TestDB_SearchSkipsCookedVersions(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	raw := rawChicken(t, r)
	if _, err := r.UpsertCookedVersion(ctx, 1, raw, 0.75); err != nil {
		t.Fatal(err)
	}
	got, _ := r.SearchWithScore(ctx, 1, "ground chicken", false)
	for _, g := range got {
		if g.Food.CookedFromFoodID != nil {
			t.Errorf("search returned cooked version %+v", g.Food)
		}
	}
	if len(got) == 0 {
		t.Error("raw food should still be found")
	}
}

func TestDB_RecipeFoodMayShareNameWithUserOnlyFood(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	if _, err := r.InsertUserOnly(ctx, 1, "Protein latte", nil, Values{Form: nutrition.FormLiquid}); err != nil {
		t.Fatal(err)
	}
	var id int
	err := r.pool.QueryRow(ctx, `
		INSERT INTO foods (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity, source, owner_user_id, is_recipe)
		VALUES ('Protein latte', NULL, 0, 0, 0, 0, 0, 0, 'liquid', 'ml', 100, 'user', 1, true)
		RETURNING id`).Scan(&id)
	if err != nil {
		t.Fatalf("recipe food with same name should be allowed: %v", err)
	}
	got, err := r.GetByID(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	if !got.IsRecipe {
		t.Error("IsRecipe = false, want true")
	}
}

func TestDB_SearchExcludesRecipeFoodsWhenAsked(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	var id int
	if err := r.pool.QueryRow(ctx, `
		INSERT INTO foods (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity, source, owner_user_id, is_recipe)
		VALUES ('Kirkland Chicken rice bowl', 'Kirkland', 150, 0, 0, 0, 0, 0, 'solid', 'g', 100, 'user', 1, true)
		RETURNING id`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	linkRecipe(t, r, 1, "Kirkland Chicken rice bowl", id)
	if got, _ := r.SearchWithScore(ctx, 1, "chicken rice bowl", false); len(got) != 1 || got[0].Food.ID != id {
		t.Errorf("meal search should find the recipe food, got %+v", got)
	}
	if got, _ := r.SearchWithScore(ctx, 1, "chicken rice bowl", true); len(got) != 0 {
		t.Errorf("ingredient search should skip recipe foods, got %+v", got)
	}
	if got, _ := r.SearchBranded(ctx, 1, "Kirkland", "chicken rice bowl", false); len(got) != 1 {
		t.Errorf("branded meal search should find the recipe food, got %+v", got)
	}
	if got, _ := r.SearchBranded(ctx, 1, "Kirkland", "chicken rice bowl", true); len(got) != 0 {
		t.Errorf("branded ingredient search should skip recipe foods, got %+v", got)
	}
}

func linkRecipe(t *testing.T, r *Repository, userID int, title string, foodID int) {
	t.Helper()
	if _, err := r.pool.Exec(context.Background(),
		`INSERT INTO recipes (user_id, title, form, food_id) VALUES ($1, $2, 'solid', $3)`, userID, title, foodID); err != nil {
		t.Fatal(err)
	}
}

func TestDB_SearchHidesOrphanedRecipeFoods(t *testing.T) {
	r := testRepo(t)
	ctx := context.Background()
	if _, err := r.pool.Exec(ctx, `TRUNCATE recipe_ingredients, recipes CASCADE`); err != nil {
		t.Fatal(err)
	}
	var id int
	if err := r.pool.QueryRow(ctx, `
		INSERT INTO foods (name, brand, calories, protein, carbs, fat, fiber, sodium, form, unit, unit_quantity, source, owner_user_id, is_recipe)
		VALUES ('Chicken rice bowl', NULL, 150, 0, 0, 0, 0, 0, 'solid', 'g', 100, 'user', 1, true)
		RETURNING id`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	linkRecipe(t, r, 1, "Chicken rice bowl", id)
	if got, _ := r.SearchWithScore(ctx, 1, "chicken rice bowl", false); len(got) != 1 {
		t.Fatalf("live recipe food should be found, got %+v", got)
	}
	if got, _ := r.SearchBranded(ctx, 1, "", "chicken rice bowl", false); len(got) != 1 {
		t.Fatalf("live recipe food should be found by branded search, got %+v", got)
	}
	if _, err := r.pool.Exec(ctx, `DELETE FROM recipes WHERE food_id = $1`, id); err != nil {
		t.Fatal(err)
	}
	if got, _ := r.SearchWithScore(ctx, 1, "chicken rice bowl", false); len(got) != 0 {
		t.Errorf("orphaned recipe food should be hidden, got %+v", got)
	}
	if got, _ := r.SearchBranded(ctx, 1, "", "chicken rice bowl", false); len(got) != 0 {
		t.Errorf("orphaned recipe food should be hidden from branded search, got %+v", got)
	}
	if _, err := r.GetByID(ctx, id); err != nil {
		t.Errorf("orphaned food must stay readable by id for past meals: %v", err)
	}
}
