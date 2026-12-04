package meals

import (
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)


func TestTitleIngredient_PrefixesBrand(t *testing.T) {
	got := titleIngredient(nutrition.Food{Name: "Fudge Brownie Protein Bar", Brand: strp("David")})
	if got != "David Fudge Brownie Protein Bar (brand: David)" {
		t.Errorf("got %q", got)
	}
}

func TestTitleIngredient_BrandAlreadyInName(t *testing.T) {
	got := titleIngredient(nutrition.Food{Name: "David Protein Bar", Brand: strp("david")})
	if got != "David Protein Bar (brand: david)" {
		t.Errorf("got %q", got)
	}
}

func TestTitleIngredient_Unbranded(t *testing.T) {
	for _, b := range []*string{nil, strp("  ")} {
		if got := titleIngredient(nutrition.Food{Name: "White Rice", Brand: b}); got != "White Rice" {
			t.Errorf("brand %v: got %q", b, got)
		}
	}
}
