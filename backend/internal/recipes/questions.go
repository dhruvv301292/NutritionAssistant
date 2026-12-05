package recipes

import (
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/ai"
)

// Question builds the single follow-up the user is asked after parsing:
// brand questions first (one per flagged item), then one sentence asking
// for every missing amount. Returns "" when nothing is flagged.
func Question(items []ai.ParsedRecipeItem) string {
	var brands, missing []string
	for _, it := range items {
		if it.BrandQuestion {
			brands = append(brands, "Which brand of "+it.Name+"?")
		}
		if it.QuantityMissing {
			missing = append(missing, it.Name)
		}
	}
	parts := brands
	if len(missing) > 0 {
		parts = append(parts, "How much "+joinNames(missing)+"?")
	}
	return strings.Join(parts, " ")
}

func joinNames(names []string) string {
	if len(names) == 1 {
		return names[0]
	}
	return strings.Join(names[:len(names)-1], ", ") + " and " + names[len(names)-1]
}
