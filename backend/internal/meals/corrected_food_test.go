package meals

import (
	"context"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

func TestDailySummary_ItemsUseTheUsersCorrectedFood(t *testing.T) {
	shared := nutrition.Food{ID: 10, Name: "Chicken Soup", Sodium: 1000, Form: nutrition.FormSolid, Unit: nutrition.UnitG, UnitQuantity: 100}
	base := 10
	corrected := shared
	corrected.ID, corrected.Sodium, corrected.BasedOnFoodID = 11, 200, &base

	store := &fakeMealStore{logs: []Log{{ID: 1, UserID: 7, Slot: "lunch", Items: []LogItem{{ID: 5, FoodID: 10, Quantity: 100, Unit: "g"}}}}}
	ff := &fakeFoods{
		byID:   map[int]nutrition.Food{10: shared},
		copies: map[int]map[int]nutrition.Food{7: {10: corrected}},
	}
	s := &Service{repo: store, foodService: ff}

	sum, err := s.DailySummary(context.Background(), 7, "2026-12-03", 0)
	if err != nil {
		t.Fatal(err)
	}
	item := sum.Meals[0].Items[0]
	if item.Food == nil || item.Food.ID != 11 {
		t.Fatalf("item should use user 7's corrected copy 11, got %+v", item.Food)
	}
	if item.Nutrition == nil || item.Nutrition.Sodium != 200 {
		t.Errorf("sodium should come from the copy (200), got %+v", item.Nutrition)
	}
	if sum.Total.Sodium != 200 {
		t.Errorf("day total sodium = %v, want 200", sum.Total.Sodium)
	}
}
