package nutrition

import (
	"errors"
	"math"
	"testing"
)

func solid() Food            { return Food{Form: FormSolid, Unit: UnitG, UnitQuantity: 100} }
func liquid() Food           { return Food{Form: FormLiquid, Unit: UnitML, UnitQuantity: 100} }
func f64(v float64) *float64 { return &v }

func approx(a, b float64) bool { return math.Abs(a-b) < 1e-3 }

func mustBasis(t *testing.T, q float64, unit string, f Food) float64 {
	t.Helper()
	got, err := ToBasis(q, unit, f)
	if err != nil {
		t.Fatalf("ToBasis(%v, %q): unexpected error %v", q, unit, err)
	}
	return got
}

func TestToBasis_GramsForSolid(t *testing.T) {
	if got := mustBasis(t, 230, "g", solid()); got != 230 {
		t.Errorf("got %v, want 230", got)
	}
}

func TestToBasis_MLForLiquid(t *testing.T) {
	if got := mustBasis(t, 330, "ml", liquid()); got != 330 {
		t.Errorf("got %v, want 330", got)
	}
}

func TestToBasis_OuncesForSolid(t *testing.T) {
	if got := mustBasis(t, 8, "oz", solid()); got != 8*28.3495 {
		t.Errorf("got %v, want %v", got, 8*28.3495)
	}
}

func TestToBasis_OuncesForLiquidAreFluidOunces(t *testing.T) {
	// The "20oz ube latte" that used to fail.
	if got := mustBasis(t, 20, "oz", liquid()); !approx(got, 591.47) {
		t.Errorf("got %v, want 591.47", got)
	}
}

func TestToBasis_EverydayUnits(t *testing.T) {
	cases := []struct {
		q    float64
		unit string
		food Food
		want float64
	}{
		{0.5, "l", liquid(), 500},
		{2, "tbsp", liquid(), 29.5736},
		{3, "tsp", liquid(), 14.78676},
		{1.5, "cup", liquid(), 354.882},
		{1.2, "kg", solid(), 1200},
		{2, "lb", solid(), 907.184},
	}
	for _, c := range cases {
		if got := mustBasis(t, c.q, c.unit, c.food); !approx(got, c.want) {
			t.Errorf("%v %s: got %v, want %v", c.q, c.unit, got, c.want)
		}
	}
}

func TestToBasis_WrongKindOfUnitErrors(t *testing.T) {
	cases := []struct {
		unit string
		food Food
	}{
		{"l", solid()}, {"tsp", solid()}, {"tbsp", solid()}, {"cup", solid()},
		{"kg", liquid()}, {"lb", liquid()},
	}
	for _, c := range cases {
		if _, err := ToBasis(1, c.unit, c.food); !errors.Is(err, ErrUnitMismatch) {
			t.Errorf("%s on a %s food: got %v, want ErrUnitMismatch", c.unit, c.food.Unit, err)
		}
	}
}

func TestToBasis_MLForSolidErrors(t *testing.T) {
	if _, err := ToBasis(250, "ml", solid()); !errors.Is(err, ErrUnitMismatch) {
		t.Errorf("err = %v, want ErrUnitMismatch", err)
	}
}

func TestToBasis_GramsForLiquidErrors(t *testing.T) {
	if _, err := ToBasis(250, "g", liquid()); !errors.Is(err, ErrUnitMismatch) {
		t.Errorf("err = %v, want ErrUnitMismatch", err)
	}
}

func TestToBasis_CountUsesPieceSize(t *testing.T) {
	f := solid()
	f.PieceSize = f64(50)
	if got := mustBasis(t, 2, "count", f); got != 100 {
		t.Errorf("got %v, want 100", got)
	}
}

func TestToBasis_CountWithoutPieceSizeErrors(t *testing.T) {
	if _, err := ToBasis(2, "count", solid()); !errors.Is(err, ErrNoPieceSize) {
		t.Errorf("err = %v, want ErrNoPieceSize", err)
	}
}

func TestToBasis_ServingUsesServingSize(t *testing.T) {
	f := solid()
	f.ServingSize = f64(31)
	if got := mustBasis(t, 1.5, "serving", f); got != 46.5 {
		t.Errorf("got %v, want 46.5", got)
	}
}

func TestToBasis_ServingWithoutSizeErrors(t *testing.T) {
	if _, err := ToBasis(1, "serving", solid()); !errors.Is(err, ErrNoServingSize) {
		t.Errorf("err = %v, want ErrNoServingSize", err)
	}
}

func TestToBasis_UnknownUnitErrors(t *testing.T) {
	if _, err := ToBasis(1, "cups", solid()); !errors.Is(err, ErrUnknownUnit) {
		t.Errorf("err = %v, want ErrUnknownUnit", err)
	}
}

func TestPerServingToPer100(t *testing.T) {
	got, err := PerServingToPer100(Nutrition{Calories: 120, Protein: 24, Carbs: 3, Fat: 1.5}, 31)
	if err != nil {
		t.Fatalf("unexpected error %v", err)
	}
	if !approx(got.Calories, 387.0968) || !approx(got.Protein, 77.4194) || !approx(got.Fat, 4.8387) {
		t.Errorf("got %+v", got)
	}
}

func TestPerServingToPer100_RejectsZero(t *testing.T) {
	if _, err := PerServingToPer100(Nutrition{Calories: 120}, 0); err == nil {
		t.Error("expected error for zero serving size")
	}
}

func TestUnitForForm(t *testing.T) {
	if UnitForForm(FormSolid) != UnitG || UnitForForm(FormLiquid) != UnitML {
		t.Error("solid must map to g and liquid to ml")
	}
}

func TestCalculateNutrition_Per100(t *testing.T) {
	f := solid()
	f.Calories, f.Protein = 400, 80
	n, err := CalculateNutrition(f, 30, "g")
	if err != nil {
		t.Fatalf("unexpected error %v", err)
	}
	if n.Calories != 120 || n.Protein != 24 {
		t.Errorf("got %+v, want calories 120 protein 24", n)
	}
}

func TestNormalizeUnit(t *testing.T) {
	cases := map[string]string{
		// Already a parse unit: unchanged.
		"g": "g", "ml": "ml", "oz": "oz", "count": "count", "serving": "serving",
		// Spelled out, plural or capitalised.
		"Grams": "g", "kilograms": "kg", "ounces": "oz", "fl oz": "oz", "lbs": "lb",
		"mL": "ml", "litres": "l", "liter": "l", "teaspoons": "tsp", "Tbsp": "tbsp", "cups": "cup",
		"scoop": "serving", "servings": "serving", "portion": "serving",
		// Containers and pieces the model sometimes says instead of count.
		"can": "count", "Cans": "count", "bottle": "count", "bar": "count", "slice": "count", "piece": "count",
		" can ": "count",
	}
	for in, want := range cases {
		if got := NormalizeUnit(in); got != want {
			t.Errorf("NormalizeUnit(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestToBasis_CanOfADrinkUsesItsPieceSize(t *testing.T) {
	piece := 355.0
	food := Food{Unit: UnitML, PieceSize: &piece}
	got, err := ToBasis(1, NormalizeUnit("can"), food)
	if err != nil || got != 355 {
		t.Fatalf("got %v, %v; want 355", got, err)
	}
}

func recipeFood() Food {
	f := solid()
	f.IsRecipe = true
	f.BatchSize = f64(990)
	f.ServingSize = f64(100)
	return f
}

func TestToBasis_BatchOnRecipe(t *testing.T) {
	if got := mustBasis(t, 0.5, "batch", recipeFood()); !approx(got, 495) {
		t.Errorf("0.5 batch = %v, want 495", got)
	}
}

func TestToBasis_BatchOnRecipeWithoutBatchSize(t *testing.T) {
	f := recipeFood()
	f.BatchSize = nil
	if _, err := ToBasis(1, "batch", f); !errors.Is(err, ErrNoServingSize) {
		t.Errorf("got %v, want ErrNoServingSize", err)
	}
}

func TestToBasis_BatchOnNonRecipeIsMismatch(t *testing.T) {
	f := solid()
	f.ServingSize = f64(30)
	f.BatchSize = f64(500)
	if _, err := ToBasis(1, "batch", f); !errors.Is(err, ErrUnitMismatch) {
		t.Errorf("got %v, want ErrUnitMismatch", err)
	}
}

func TestToBasis_ServingOnRecipeUsesServingSize(t *testing.T) {
	if got := mustBasis(t, 2, "serving", recipeFood()); !approx(got, 200) {
		t.Errorf("2 servings = %v, want 200", got)
	}
}

func TestNormalizeUnit_Batch(t *testing.T) {
	for _, u := range []string{"batch", "batches", "Batch"} {
		if got := NormalizeUnit(u); got != "batch" {
			t.Errorf("NormalizeUnit(%q) = %q, want batch", u, got)
		}
	}
}
