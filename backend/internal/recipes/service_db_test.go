package recipes

import (
	"context"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// foodService is the real foods service on the fixture's DB, wired to keep
// recipes in step.
func (f fixture) foodService() *foods.Service {
	svc := foods.NewService(f.foods)
	svc.SetRecipeSyncer(f.r)
	return svc
}

func TestDB_SaveValuesCopyRepointsRecipes(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	rice := f.shared(t, "Rice dry", 360, nutrition.FormSolid)
	rows := []IngredientRow{{FoodID: rice.ID, Quantity: 200, CookedYield: ptr(3.0)}}
	id1, err := f.r.Create(ctx, 1, "Rice", nutrition.FormSolid, nil, nil, rows)
	if err != nil {
		t.Fatal(err)
	}
	id2, err := f.r.Create(ctx, 2, "Rice", nutrition.FormSolid, nil, nil, rows)
	if err != nil {
		t.Fatal(err)
	}

	// User 1 corrects the global rice: 100 g = 350 kcal.
	copyFood, err := f.foodService().SaveValues(ctx, 1, foods.SaveValuesRequest{
		BaseFoodID: &rice.ID, Form: nutrition.FormSolid, ServingSize: 100,
		PerServing: nutrition.Nutrition{Calories: 350}})
	if err != nil {
		t.Fatal(err)
	}

	r1, err := f.r.Get(ctx, 1, id1)
	if err != nil {
		t.Fatal(err)
	}
	if r1.Ingredients[0].Food.ID != copyFood.ID {
		t.Errorf("user 1 ingredient food = %d, want their copy %d", r1.Ingredients[0].Food.ID, copyFood.ID)
	}
	// 200 g x 350 / 100 = 700 kcal over a 600 g batch.
	if got := f.linked(t, r1.FoodID).Calories; !near(got, 700.0/600*100, 0.01) {
		t.Errorf("user 1 linked kcal/100 = %v, want %v", got, 700.0/600*100)
	}

	r2, err := f.r.Get(ctx, 2, id2)
	if err != nil {
		t.Fatal(err)
	}
	if r2.Ingredients[0].Food.ID != rice.ID {
		t.Errorf("user 2 ingredient food = %d, want the global %d", r2.Ingredients[0].Food.ID, rice.ID)
	}
	if got := f.linked(t, r2.FoodID).Calories; !near(got, 720.0/600*100, 0.01) {
		t.Errorf("user 2 linked kcal/100 = %v, want unchanged %v", got, 720.0/600*100)
	}
}

func TestDB_SaveValuesOnOwnedIngredientResyncsRecipe(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	svc := f.foodService()
	own, err := f.foods.InsertUserOnly(ctx, 1, "Chicken", nil, foods.Values{Form: nutrition.FormSolid,
		Per100: nutrition.Nutrition{Calories: 100}})
	if err != nil {
		t.Fatal(err)
	}
	id, err := f.r.Create(ctx, 1, "Chicken", nutrition.FormSolid, nil, nil, []IngredientRow{{FoodID: own.ID, Quantity: 100}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SaveValues(ctx, 1, foods.SaveValuesRequest{BaseFoodID: &own.ID, Form: nutrition.FormSolid,
		ServingSize: 100, PerServing: nutrition.Nutrition{Calories: 150}}); err != nil {
		t.Fatal(err)
	}
	rec, _ := f.r.Get(ctx, 1, id)
	if got := f.linked(t, rec.FoodID).Calories; !near(got, 150, 0.01) {
		t.Errorf("linked kcal/100 = %v, want 150", got)
	}
	if _, err := svc.SaveValues(ctx, 1, foods.SaveValuesRequest{BaseFoodID: &rec.FoodID, Form: nutrition.FormSolid,
		ServingSize: 100, PerServing: nutrition.Nutrition{Calories: 1}}); err == nil {
		t.Error("editing a recipe food's values should be rejected")
	}
}

func TestDB_ServiceSaveAppliesIngredientRules(t *testing.T) {
	f := newFixture(t)
	ctx := context.Background()
	s := &Service{store: f.r, foods: f.foodService(), cooked: f.foods}
	kirkland := "Kirkland"
	chicken := nutrition.Food{Name: "Ground Chicken", Brand: &kirkland, Form: nutrition.FormSolid, Calories: 150, Source: "fatsecret"}
	zucchini := nutrition.Food{Name: "Zucchini", Form: nutrition.FormSolid, Calories: 20, Source: "llm"}
	oil := nutrition.Food{Name: "Olive Oil", Form: nutrition.FormSolid, Calories: 884, Source: "usda"}

	rec, err := s.Save(ctx, 1, SaveRequest{Title: " Chicken Zucchini ", Form: nutrition.FormSolid, Ingredients: []SaveIngredient{
		{Draft: &chicken, Edited: true, Quantity: 500, CookedYield: ptr(0.75)},
		{Draft: &zucchini, Edited: true, Quantity: 300},
		{Draft: &oil, Quantity: 15},
	}})
	if err != nil {
		t.Fatal(err)
	}
	if rec.Title != "Chicken Zucchini" || len(rec.Ingredients) != 3 {
		t.Fatalf("recipe = %+v", rec)
	}
	got := rec.Ingredients
	if got[0].Food.OwnerUserID != nil || got[0].Food.Source != "user" {
		t.Errorf("branded edited: owner %v source %q, want global 'user'", got[0].Food.OwnerUserID, got[0].Food.Source)
	}
	if got[1].Food.OwnerUserID == nil || *got[1].Food.OwnerUserID != 1 {
		t.Errorf("unbranded edited: owner %v, want personal", got[1].Food.OwnerUserID)
	}
	if got[2].Food.OwnerUserID != nil || got[2].Food.Source != "usda" {
		t.Errorf("unbranded unedited: owner %v source %q, want global usda", got[2].Food.OwnerUserID, got[2].Food.Source)
	}
	// 500 x 0.75 + 300 + 15 = 690 g.
	if !near(rec.BatchSize, 690, 0.001) {
		t.Errorf("batch = %v, want 690", rec.BatchSize)
	}

	// User 2 cannot use user 1's personal zucchini.
	zid := got[1].Food.ID
	if _, err := s.Save(ctx, 2, SaveRequest{Title: "Mine", Form: nutrition.FormSolid,
		Ingredients: []SaveIngredient{{FoodID: &zid, Quantity: 100}}}); err != foods.ErrFoodNotVisible {
		t.Errorf("err = %v, want ErrFoodNotVisible", err)
	}
	// A recipe food cannot be an ingredient.
	if _, err := s.Save(ctx, 1, SaveRequest{Title: "Nested", Form: nutrition.FormSolid,
		Ingredients: []SaveIngredient{{FoodID: &rec.FoodID, Quantity: 100}}}); err != ErrRecipeInRecipe {
		t.Errorf("err = %v, want ErrRecipeInRecipe", err)
	}
}
