package meals

import (
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// titleIngredient is how a food is listed to the meal-title generator. A
// branded food leads with its brand and says it's a brand, so the title can
// keep it ("David Protein Bar", not "Fudge Brownie Protein Bar").
func titleIngredient(f nutrition.Food) string {
	if f.Brand == nil || strings.TrimSpace(*f.Brand) == "" {
		return f.Name
	}
	brand := strings.TrimSpace(*f.Brand)
	name := f.Name
	if !strings.Contains(strings.ToLower(name), strings.ToLower(brand)) {
		name = brand + " " + name
	}
	return name + " (brand: " + brand + ")"
}
