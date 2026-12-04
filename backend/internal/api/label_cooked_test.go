package api

import (
	"context"
	"math"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

type fakeCookedLabeler struct {
	saved, cooked nutrition.Food
	cookedErr     error
	calls         []string
}

func (f *fakeCookedLabeler) SaveLabelFood(_ context.Context, _ int, draft nutrition.Food) (nutrition.Food, error) {
	f.calls = append(f.calls, "SaveLabelFood")
	return f.saved, nil
}

func (f *fakeCookedLabeler) CookedVersion(_ context.Context, _ int, raw nutrition.Food) (nutrition.Food, error) {
	f.calls = append(f.calls, "CookedVersion")
	return f.cooked, f.cookedErr
}

func chickenLabel(prep *string) nutrition.Label {
	return nutrition.Label{
		Name: "Ground Chicken", Form: nutrition.FormSolid, Basis: "serving", BasisSize: fp(112),
		Calories: 160, Protein: 22, Fat: 9, SodiumMg: fp(105),
		AmountQuantity: 136, AmountUnit: "g", AmountPreparation: prep,
	}
}

func cookedChickenFake() *fakeCookedLabeler {
	y, raw := 0.75, 5
	return &fakeCookedLabeler{
		saved: nutrition.Food{ID: 5, Name: "Ground Chicken", Form: nutrition.FormSolid, Unit: nutrition.UnitG},
		cooked: nutrition.Food{ID: 6, Name: "Ground Chicken (cooked)", Form: nutrition.FormSolid, Unit: nutrition.UnitG,
			UnitQuantity: 100, Calories: 190.48, CookedFromFoodID: &raw, CookedYield: &y},
	}
}

func cookedWord() *string { s := "cooked"; return &s }

func TestCookedLabelResult_UsesCookedVersion(t *testing.T) {
	l := chickenLabel(cookedWord())
	res, _ := labelItemResult(l)
	f := cookedChickenFake()
	got := cookedLabelResult(context.Background(), f, 1, l, res)
	if got.MatchedFood == nil || got.MatchedFood.ID != 6 || got.Draft != nil {
		t.Fatalf("result %+v, want matched cooked version 6 and no draft", got)
	}
	if got.Quantity != 136 || got.Unit != "g" || math.Abs(got.Nutrition.Calories-259.05) > 0.1 {
		t.Errorf("q %v %s kcal %v, want 136 g ≈259", got.Quantity, got.Unit, got.Nutrition.Calories)
	}
}

func TestCookedLabelResult_NoPreparationKeepsDraft(t *testing.T) {
	l := chickenLabel(nil)
	res, _ := labelItemResult(l)
	f := cookedChickenFake()
	got := cookedLabelResult(context.Background(), f, 1, l, res)
	if got.Draft == nil || got.MatchedFood != nil || len(f.calls) != 0 {
		t.Errorf("result %+v calls %v, want the unsaved draft and no writes", got, f.calls)
	}
}

func TestCookedLabelResult_NoYieldKeepsDraft(t *testing.T) {
	l := chickenLabel(cookedWord())
	res, _ := labelItemResult(l)
	f := cookedChickenFake()
	f.cookedErr = foods.ErrNoYield
	got := cookedLabelResult(context.Background(), f, 1, l, res)
	if got.Draft == nil || got.MatchedFood != nil {
		t.Errorf("result %+v, want the draft as before", got)
	}
}
