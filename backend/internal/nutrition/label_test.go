package nutrition

import (
	"errors"
	"math"
	"testing"
)

func f(v float64) *float64 { return &v }

func near(t *testing.T, what string, got, want float64) {
	t.Helper()
	if math.Abs(got-want) > 0.05 {
		t.Errorf("%s = %.3f, want %.3f", what, got, want)
	}
}

// The matcha langue de chat label from Japan: values per piece, no weight,
// salt instead of sodium, 3 pieces per box.
func matcha(qty float64, unit string) Label {
	return Label{
		Name: "Matcha Langue de Chat", Form: FormSolid,
		Basis: "piece", BasisSize: f(12), BasisSizeEstimated: true,
		Calories: 64, Protein: 0.7, Carbs: 6.9, Fat: 3.7, SaltG: f(0.03),
		PiecesPerPack: f(3), AmountQuantity: qty, AmountUnit: unit,
	}
}

func TestFromLabel_MatchaPerPiece(t *testing.T) {
	food, q, err := FromLabel(matcha(2, "count"))
	if err != nil {
		t.Fatal(err)
	}
	near(t, "kcal/100", food.Calories, 533.33)
	near(t, "sodium/100", food.Sodium, 98.43)
	if food.Fiber != 0 || food.Unit != UnitG || food.UnitQuantity != 100 || food.Source != "llm" {
		t.Errorf("food = %+v", food)
	}
	if food.PieceSize == nil || *food.PieceSize != 12 || food.ServingSize != nil {
		t.Errorf("sizes: piece=%v serving=%v", food.PieceSize, food.ServingSize)
	}
	near(t, "quantity", q, 24)
	n, _ := CalculateNutrition(food, q, UnitG)
	near(t, "eaten kcal", n.Calories, 128)
}

func TestFromLabel_HalfBox(t *testing.T) {
	_, q, err := FromLabel(matcha(0.5, "pack"))
	if err != nil {
		t.Fatal(err)
	}
	near(t, "quantity", q, 18)
}

func TestFromLabel_PackSize(t *testing.T) {
	l := Label{Name: "Bar", Form: FormSolid, Basis: "serving", BasisSize: f(30), Calories: 120,
		PackSize: f(90), AmountQuantity: 1, AmountUnit: "pack"}
	_, q, err := FromLabel(l)
	if err != nil {
		t.Fatal(err)
	}
	near(t, "quantity", q, 90)
}

func TestFromLabel_PackUnknown(t *testing.T) {
	l := Label{Name: "Bar", Form: FormSolid, Basis: "serving", BasisSize: f(30), Calories: 120,
		AmountQuantity: 1, AmountUnit: "pack"}
	food, q, err := FromLabel(l)
	if !errors.Is(err, ErrNoPackSize) || q != 0 || food.Name != "Bar" {
		t.Fatalf("got food=%v q=%v err=%v", food.Name, q, err)
	}
}

func TestFromLabel_PerServingSodium(t *testing.T) {
	l := Label{Name: "Crackers", Form: FormSolid, Basis: "serving", BasisSize: f(40), Calories: 200,
		SodiumMg: f(200), AmountQuantity: 1, AmountUnit: "serving"}
	food, q, err := FromLabel(l)
	if err != nil {
		t.Fatal(err)
	}
	near(t, "sodium/100", food.Sodium, 500)
	if food.ServingSize == nil || *food.ServingSize != 40 {
		t.Errorf("serving size %v", food.ServingSize)
	}
	near(t, "quantity", q, 40)
}

func TestFromLabel_Per100(t *testing.T) {
	l := Label{Name: "Tea", Form: FormLiquid, Basis: "100", Calories: 20, Carbs: 5,
		AmountQuantity: 330, AmountUnit: "ml"}
	food, q, err := FromLabel(l)
	if err != nil {
		t.Fatal(err)
	}
	if food.Unit != UnitML || food.Calories != 20 || food.Carbs != 5 {
		t.Errorf("food = %+v", food)
	}
	near(t, "quantity", q, 330)
}

func TestFromLabel_ServingOnPieceLabel(t *testing.T) {
	_, q, err := FromLabel(matcha(1, "serving"))
	if !errors.Is(err, ErrNoServingSize) || q != 0 {
		t.Fatalf("q=%v err=%v", q, err)
	}
}

func TestFromLabel_NoBasisSize(t *testing.T) {
	l := matcha(1, "count")
	l.BasisSize = nil
	if _, _, err := FromLabel(l); !errors.Is(err, ErrLabelNoBasisSize) {
		t.Fatalf("err = %v", err)
	}
}

// "Serving size 2 tortillas (52g)", values per serving, user had 3 tortillas.
func TestFromLabel_ServingOfSeveralPiecesCountsPieces(t *testing.T) {
	l := Label{
		Name: "Tortillas", Form: FormSolid, Basis: "serving", BasisSize: f(52),
		Calories: 150, Protein: 4, Carbs: 26, Fat: 4, SodiumMg: f(430),
		PiecesPerServing: f(2), AmountQuantity: 3, AmountUnit: "count",
	}
	food, q, err := FromLabel(l)
	if err != nil {
		t.Fatal(err)
	}
	if food.PieceSize == nil || *food.PieceSize != 26 || food.ServingSize == nil || *food.ServingSize != 52 {
		t.Errorf("piece %v serving %v, want 26 / 52", food.PieceSize, food.ServingSize)
	}
	near(t, "quantity", q, 78)
}

func TestFromLabel_LookupSourceIsLabel(t *testing.T) {
	food, _, err := FromLabel(matcha(1, "count"))
	if err != nil {
		t.Fatal(err)
	}
	if food.LookupSource == nil || *food.LookupSource != LookupSourceLabel {
		t.Errorf("lookup source = %v, want %q", food.LookupSource, LookupSourceLabel)
	}
}
