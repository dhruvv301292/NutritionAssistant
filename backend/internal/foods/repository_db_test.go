package foods

import (
	"context"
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

	got1, _ := r.SearchWithScore(ctx, 1, "whey protien")
	if len(got1) != 1 || got1[0].Food.ID != copyFood.ID {
		t.Errorf("user 1 should see only their copy %d, got %+v", copyFood.ID, got1)
	}
	got2, _ := r.SearchWithScore(ctx, 2, "whey protien")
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
