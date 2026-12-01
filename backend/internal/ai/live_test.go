package ai

import (
	"context"
	"os"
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
