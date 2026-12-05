package recipes

import (
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/ai"
)

func item(name string, brand, missing bool) ai.ParsedRecipeItem {
	return ai.ParsedRecipeItem{ParsedItem: ai.ParsedItem{Name: name}, BrandQuestion: brand, QuantityMissing: missing}
}

func TestQuestion_None(t *testing.T) {
	if got := Question([]ai.ParsedRecipeItem{item("rice", false, false)}); got != "" {
		t.Errorf("got %q, want empty", got)
	}
}

func TestQuestion_BrandAndAmounts(t *testing.T) {
	got := Question([]ai.ParsedRecipeItem{
		item("ground chicken", true, false),
		item("rice", false, true),
		item("olive oil", false, true),
	})
	want := "Which brand of ground chicken? How much rice and olive oil?"
	if got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestQuestion_ThreeAmounts(t *testing.T) {
	got := Question([]ai.ParsedRecipeItem{item("a", false, true), item("b", false, true), item("c", false, true)})
	if want := "How much a, b and c?"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}
