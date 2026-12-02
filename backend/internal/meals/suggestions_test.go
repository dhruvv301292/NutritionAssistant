package meals

import (
	"context"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

type fakeSuggestionStore struct {
	fakeMealStore
	days int
	rows []SuggestionRow
}

func (f *fakeSuggestionStore) SuggestionCounts(context.Context, int, int) (int, []SuggestionRow, error) {
	return f.days, f.rows, nil
}

func suggestionService(days int, rows []SuggestionRow, foods map[int]nutrition.Food) *Service {
	saved := &[]LogItem{}
	return &Service{
		repo:        &fakeSuggestionStore{fakeMealStore: fakeMealStore{saved: saved}, days: days, rows: rows},
		foodService: &fakeFoods{byID: foods},
	}
}

var riceFood = nutrition.Food{ID: 7, Name: "Rice", Unit: nutrition.UnitG}

func TestSuggestions_NeedsThreeDays(t *testing.T) {
	rows := []SuggestionRow{{Slot: "lunch", FoodID: 7, Quantity: 150, Unit: "g"}}
	got, err := suggestionService(2, rows, map[int]nutrition.Food{7: riceFood}).Suggestions(context.Background(), 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got.Eligible || len(got.Slots["lunch"]) != 0 {
		t.Fatalf("2 days: %+v", got)
	}
	got, err = suggestionService(3, rows, map[int]nutrition.Food{7: riceFood}).Suggestions(context.Background(), 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	lunch := got.Slots["lunch"]
	if !got.Eligible || len(lunch) != 1 || lunch[0].Food.Name != "Rice" || lunch[0].Quantity != 150 || lunch[0].Unit != "g" {
		t.Fatalf("3 days: %+v", got)
	}
	for _, slot := range []string{"breakfast", "lunch", "dinner", "snack"} {
		if got.Slots[slot] == nil {
			t.Errorf("slot %s should be an empty list, not missing", slot)
		}
	}
}

func TestSuggestions_SkipsMissingFoods(t *testing.T) {
	rows := []SuggestionRow{{Slot: "lunch", FoodID: 99, Quantity: 1, Unit: "g"}, {Slot: "lunch", FoodID: 7, Quantity: 150, Unit: "g"}}
	got, err := suggestionService(5, rows, map[int]nutrition.Food{7: riceFood}).Suggestions(context.Background(), 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Slots["lunch"]) != 1 || got.Slots["lunch"][0].Food.ID != 7 {
		t.Fatalf("got %+v", got.Slots["lunch"])
	}
}
