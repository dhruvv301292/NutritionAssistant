package recipes

import (
	"errors"
	"testing"

	"math"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

func inDelta(t *testing.T, want, got, delta float64) {
	t.Helper()
	if math.Abs(want-got) > delta {
		t.Errorf("want %v, got %v", want, got)
	}
}

func f(cal float64, unit string) nutrition.Food {
	return nutrition.Food{Calories: cal, Protein: cal / 10, Carbs: cal / 20, Fat: cal / 30, Fiber: 1, Sodium: 2, Unit: unit, UnitQuantity: 100}
}

func specIngredients() []Ingredient {
	y1, y2 := 0.75, 3.0
	return []Ingredient{
		{Food: f(142, nutrition.UnitG), Quantity: 500, CookedYield: &y1},
		{Food: f(360, nutrition.UnitG), Quantity: 200, CookedYield: &y2},
		{Food: f(800, nutrition.UnitG), Quantity: 15},
	}
}

func TestBatchSize_SpecExample(t *testing.T) {
	inDelta(t, 990, BatchSize(specIngredients()), 1e-9)
}

func TestPer100_SpecExample(t *testing.T) {
	n, size, err := Per100(specIngredients())
	if err != nil {
		t.Fatal(err)
	}
	inDelta(t, 990, size, 1e-9)
	inDelta(t, 156.6, n.Calories, 0.1)
}

func TestBatchSize_MlCountsAsGrams(t *testing.T) {
	ings := []Ingredient{
		{Food: f(50, nutrition.UnitML), Quantity: 300},
		{Food: f(400, nutrition.UnitG), Quantity: 31},
	}
	inDelta(t, 331, BatchSize(ings), 1e-9)
}

func TestPer100_Empty(t *testing.T) {
	_, _, err := Per100(nil)
	if !errors.Is(err, ErrEmptyRecipe) {
		t.Errorf("want ErrEmptyRecipe, got %v", err)
	}
}
