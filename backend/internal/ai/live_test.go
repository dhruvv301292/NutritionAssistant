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
