package meals

import (
	"context"
	"math"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

func strp(s string) *string { return &s }

func ownGroundChicken() nutrition.Food {
	f := per100Solid(10, "Ground Chicken", 200)
	owner := 7
	f.OwnerUserID = &owner
	return f
}

func cookedGroundChicken() nutrition.Food {
	f := per100Solid(11, "Ground Chicken (cooked)", 266.67)
	owner, raw, y := 7, 10, 0.75
	f.OwnerUserID, f.CookedFromFoodID, f.CookedYield = &owner, &raw, &y
	return f
}

func sharedCookedChicken() nutrition.Food { return per100Solid(20, "Chicken, ground, cooked", 190) }

func cookedSearcher(raw nutrition.Food) *fakeSearcher {
	return &fakeSearcher{
		byQuery: map[string][]foods.ScoredFood{
			"ground chicken":        {{Food: raw, Similarity: 1}},
			"cooked ground chicken": {{Food: sharedCookedChicken(), Similarity: 0.9}},
		},
		cooked: map[int]nutrition.Food{10: cookedGroundChicken()},
	}
}

func chickenItem(prep *string) ItemRequest {
	return ItemRequest{FoodName: "ground chicken", Quantity: 150, Unit: "g", Preparation: prep}
}

func TestResolveItem_CookedUsesCookedVersion(t *testing.T) {
	m := &Matcher{foodService: cookedSearcher(ownGroundChicken())}
	got := m.resolveItem(context.Background(), 7, chickenItem(strp("cooked")))
	if got.MatchedFood == nil || got.MatchedFood.ID != 11 {
		t.Fatalf("matched %+v, want cooked version 11", got.MatchedFood)
	}
	if math.Abs(got.Nutrition.Calories-400) > 0.1 {
		t.Errorf("calories = %v, want ≈400", got.Nutrition.Calories)
	}
}

func TestResolveItem_NoPreparationKeepsRawFood(t *testing.T) {
	f := cookedSearcher(ownGroundChicken())
	got := (&Matcher{foodService: f}).resolveItem(context.Background(), 7, chickenItem(nil))
	if got.MatchedFood == nil || got.MatchedFood.ID != 10 || f.cookedCalls != 0 {
		t.Errorf("matched %+v cooked calls %d, want raw 10 and no cooked lookup", got.MatchedFood, f.cookedCalls)
	}
}

func TestResolveItem_CookedSharedFoodKeepsTodayPath(t *testing.T) {
	f := cookedSearcher(per100Solid(10, "Ground Chicken", 200)) // shared: no owner
	got := (&Matcher{foodService: f}).resolveItem(context.Background(), 7, chickenItem(strp("cooked")))
	if got.MatchedFood == nil || got.MatchedFood.ID != 20 || f.cookedCalls != 0 {
		t.Errorf("matched %+v cooked calls %d, want shared cooked entry 20 and no cooked version", got.MatchedFood, f.cookedCalls)
	}
}

func TestResolveItem_CookedWithoutYieldFallsBack(t *testing.T) {
	f := cookedSearcher(ownGroundChicken())
	f.cookedErr = foods.ErrNoYield
	got := (&Matcher{foodService: f}).resolveItem(context.Background(), 7, chickenItem(strp("cooked")))
	if got.MatchedFood == nil || got.MatchedFood.ID != 20 {
		t.Errorf("matched %+v, want today's cooked lookup (20)", got.MatchedFood)
	}
}

func TestResolveItem_CookedCountFallsBackWhenCookedVersionCantConvert(t *testing.T) {
	raw := per100Solid(10, "Egg", 143)
	owner, piece := 7, 50.0
	raw.OwnerUserID, raw.PieceSize = &owner, &piece
	cookedEgg := per100Solid(11, "Egg (cooked)", 160) // no piece size
	y, rawID := 0.9, 10
	cookedEgg.OwnerUserID, cookedEgg.CookedFromFoodID, cookedEgg.CookedYield = &owner, &rawID, &y
	boiled := per100Solid(30, "Egg, boiled", 155)
	boiled.PieceSize = &piece
	f := &fakeSearcher{
		byQuery: map[string][]foods.ScoredFood{
			"egg":        {{Food: raw, Similarity: 1}},
			"boiled egg": {{Food: boiled, Similarity: 0.9}},
		},
		cooked: map[int]nutrition.Food{10: cookedEgg},
	}
	got := (&Matcher{foodService: f}).resolveItem(context.Background(), 7,
		ItemRequest{FoodName: "egg", Quantity: 2, Unit: "count", Preparation: strp("boiled")})
	if got.MatchedFood == nil || got.MatchedFood.ID != 30 || got.ErrorKind != "" {
		t.Errorf("matched %+v error %q, want today's boiled egg (30) with no error", got.MatchedFood, got.ErrorKind)
	}
}

func TestCookedPath_SkipsRecipeFood(t *testing.T) {
	bowl := per100Solid(40, "chicken rice bowl", 150)
	owner := 7
	bowl.OwnerUserID, bowl.IsRecipe = &owner, true
	f := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"chicken rice bowl":        {{Food: bowl, Similarity: 1}},
		"cooked chicken rice bowl": {{Food: bowl, Similarity: 0.8}},
	}}
	got := (&Matcher{foodService: f}).resolveItem(context.Background(), 7,
		ItemRequest{FoodName: "chicken rice bowl", Quantity: 350, Unit: "g", Preparation: strp("cooked")})
	if got.MatchedFood == nil || got.MatchedFood.ID != 40 || got.Quantity != 350 {
		t.Fatalf("matched %+v quantity %v, want recipe food 40 at 350 g", got.MatchedFood, got.Quantity)
	}
	if f.cookedCalls != 0 {
		t.Errorf("cooked version calls = %d, want 0 (recipe foods have no cooked version)", f.cookedCalls)
	}
}
