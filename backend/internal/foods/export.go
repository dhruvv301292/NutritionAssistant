package foods

import "github.com/dhruvv301292/nutrichat/internal/nutrition"

// FoodColumns and FoodDest let other packages (recipes) select and scan a
// food joined as alias f, the same way this package does.
const FoodColumns = foodColumns

func FoodDest(f *nutrition.Food) []any { return foodDest(f) }
