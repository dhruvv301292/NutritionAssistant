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
