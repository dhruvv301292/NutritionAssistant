package ai

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
)

// TestLive_ParseAndEstimateUseNewUnits calls the real Anthropic API. Skipped
// unless AI_LIVE_TEST=1 (and ANTHROPIC_API_KEY) are set.
func TestLive_ParseAndEstimateUseNewUnits(t *testing.T) {
	if os.Getenv("AI_LIVE_TEST") != "1" || os.Getenv("ANTHROPIC_API_KEY") == "" {
		t.Skip("set AI_LIVE_TEST=1 and ANTHROPIC_API_KEY to run")
	}
	c := NewClient()
	parsed, err := c.ParseMeal(context.Background(), "a scoop of whey and a can of diet coke")
	if err != nil {
		t.Fatal(err)
	}
	for _, it := range parsed.Items {
		t.Logf("parsed: %s %v %s", it.Name, it.Quantity, it.Unit)
	}
	est, err := c.EstimateNutrition(context.Background(), "diet coke", "")
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("estimate: %+v serving=%v piece=%v", est, deref(est.ServingSize), deref(est.PieceSize))
	if est.Form != "liquid" {
		t.Errorf("diet coke form = %q, want liquid", est.Form)
	}
}

func deref(p *float64) float64 {
	if p == nil {
		return -1
	}
	return *p
}

// TestLive_EditMealSoupLarge: the spec's example — a size correction on an
// existing row comes back as one update with a larger g/ml amount.
func TestLive_EditMealSoupLarge(t *testing.T) {
	if os.Getenv("AI_LIVE_TEST") != "1" || os.Getenv("ANTHROPIC_API_KEY") == "" {
		t.Skip("set AI_LIVE_TEST=1 and ANTHROPIC_API_KEY to run")
	}
	serving := 227.0
	current := []CurrentItem{{Ref: "r1", Name: "Chick-fil-A Chicken Tortilla Soup", Quantity: 227, Unit: "g", ServingSize: &serving}}
	changes, err := NewClient().EditMeal(context.Background(), "make the soup the large bowl", current)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("changes: %+v", changes)
	if len(changes) != 1 {
		t.Fatalf("want 1 change, got %d", len(changes))
	}
	ch := changes[0]
	if ch.Op != "update" || ch.Ref != "r1" || (ch.Unit != "g" && ch.Unit != "ml") || ch.Quantity <= 227 {
		t.Errorf("want update r1 > 227 g/ml, got %+v", ch)
	}
}

// TestLive_ReadLabelMatcha reads the Japanese matcha langue de chat label
// (photo path in LABEL_IMAGE, a JPEG).
func TestLive_ReadLabelMatcha(t *testing.T) {
	path := os.Getenv("LABEL_IMAGE")
	if os.Getenv("AI_LIVE_TEST") != "1" || os.Getenv("ANTHROPIC_API_KEY") == "" || path == "" {
		t.Skip("set AI_LIVE_TEST=1, ANTHROPIC_API_KEY and LABEL_IMAGE to run")
	}
	img, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	l, err := NewClient().ReadLabel(context.Background(), img, "image/jpeg", "I had 2")
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("label: %+v size=%v salt=%v", l, deref(l.BasisSize), deref(l.SaltG))
	if l.Basis != "piece" || l.Calories != 64 || l.SaltG == nil || *l.SaltG != 0.03 ||
		!strings.Contains(strings.ToLower(l.Name), "matcha") || l.AmountQuantity != 2 || l.AmountUnit != "count" {
		t.Errorf("unexpected reading: %+v", l)
	}
}


func TestLive_MealTitlePlain(t *testing.T) {
	if os.Getenv("AI_LIVE_TEST") != "1" || os.Getenv("ANTHROPIC_API_KEY") == "" {
		t.Skip("set AI_LIVE_TEST=1 and ANTHROPIC_API_KEY to run")
	}
	c := NewClient()
	for _, ingredients := range [][]string{
		{"diet coke", "whey protein powder"},
		{"chicken thigh", "white rice", "broccoli"},
		{"greek yogurt", "grapes", "whey protein powder"},
	} {
		title, err := c.GenerateMealTitle(context.Background(), ingredients)
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%v -> %q", ingredients, title)
		if n := len(strings.Fields(title)); n < 1 || n > 6 {
			t.Errorf("title %q has %d words", title, n)
		}
	}
}

func TestLive_ParseKeepsEverydayUnits(t *testing.T) {
	if os.Getenv("AI_LIVE_TEST") != "1" || os.Getenv("ANTHROPIC_API_KEY") == "" {
		t.Skip("set AI_LIVE_TEST=1 and ANTHROPIC_API_KEY to run")
	}
	c := NewClient()
	parsed, err := c.ParseMeal(context.Background(), "20oz ube latte, half a liter of water, 2 tbsp olive oil, 2 tbsp peanut butter and 3 tbsp milk")
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"latte": "oz", "water": "l", "olive": "tbsp", "peanut": "tbsp", "milk": "tbsp"}
	for _, it := range parsed.Items {
		g := "nil"
		if it.VolumeInG != nil {
			g = fmt.Sprint(*it.VolumeInG)
		}
		t.Logf("%s: %v %s (≈ %s g)", it.Name, it.Quantity, it.Unit, g)
		for k, u := range want {
			if strings.Contains(strings.ToLower(it.Name), k) && it.Unit != u {
				t.Errorf("%s: unit %q, want %q", it.Name, it.Unit, u)
			}
		}
		if (strings.Contains(it.Name, "peanut") || strings.Contains(it.Name, "olive")) && (it.VolumeInG == nil || *it.VolumeInG <= 0) {
			t.Errorf("%s: no gram estimate for a volume", it.Name)
		}
	}
}

func TestLive_EstimateCookedYield(t *testing.T) {
	if os.Getenv("AI_LIVE_TEST") != "1" || os.Getenv("ANTHROPIC_API_KEY") == "" {
		t.Skip("set AI_LIVE_TEST=1 and ANTHROPIC_API_KEY to run")
	}
	y, err := NewClient().EstimateCookedYield(context.Background(), "salmon fillet")
	if err != nil {
		t.Fatal(err)
	}
	if y < 0.6 || y > 0.95 {
		t.Errorf("salmon cooked/raw ratio = %v, want 0.6–0.95", y)
	}
}
