package nutrition

import (
	"math"
	"testing"
)

func TestCookedPer100(t *testing.T) {
	got := CookedPer100(Nutrition{Calories: 200, Protein: 20, Sodium: 80}, 0.75)
	for name, pair := range map[string][2]float64{
		"calories": {got.Calories, 266.67}, "protein": {got.Protein, 26.67}, "sodium": {got.Sodium, 106.67},
	} {
		if math.Abs(pair[0]-pair[1]) > 0.01 {
			t.Errorf("%s = %v, want ≈%v", name, pair[0], pair[1])
		}
	}
}

func TestIsCookedWord(t *testing.T) {
	for in, want := range map[string]bool{"cooked": true, "Grilled": true, "uncooked": false, "raw": false, "": false} {
		if got := IsCookedWord(in); got != want {
			t.Errorf("IsCookedWord(%q) = %v, want %v", in, got, want)
		}
	}
}
