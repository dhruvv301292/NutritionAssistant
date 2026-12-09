// Package recipes holds the recipe math: batch weight and per-100 values.
package recipes

import (
	"errors"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

var ErrEmptyRecipe = errors.New("recipe has no ingredients or zero batch size")

// Ingredient is one recipe line. Quantity is in the food's basis unit (g or
// ml). CookedYield (cooked weight / raw weight) is nil when the ingredient
// does not change weight. EnteredQuantity and EnteredUnit record what the
// user typed, for display only.
type Ingredient struct {
	Food            nutrition.Food `json:"food"`
	Quantity        float64        `json:"quantity"`
	CookedYield     *float64       `json:"cooked_yield"`
	EnteredQuantity *float64       `json:"entered_quantity"`
	EnteredUnit     *string        `json:"entered_unit"`
}

// IngredientNutrition returns the nutrition of the ingredient's Quantity.
func IngredientNutrition(ing Ingredient) nutrition.Nutrition {
	var n nutrition.Nutrition
	n.Add(ing.Food, ing.Quantity)
	return n
}

// BatchSize is the finished batch weight. When the user weighed the batch
// after cooking (cookedWeight, g or ml), that is it and no cooking ratios
// apply; otherwise each Quantity scaled by its cooked yield. Grams and
// millilitres count 1:1.
func BatchSize(ings []Ingredient, cookedWeight *float64) float64 {
	if cookedWeight != nil && *cookedWeight > 0 {
		return *cookedWeight
	}
	var total float64
	for _, ing := range ings {
		y := 1.0
		if ing.CookedYield != nil {
			y = *ing.CookedYield
		}
		total += ing.Quantity * y
	}
	return total
}

// Per100 returns the recipe's nutrition per 100 g of finished batch, and the
// batch size (see BatchSize for cookedWeight). The ingredients' nutrition is
// always their raw amounts; cooking only changes the weight it spreads over.
func Per100(ings []Ingredient, cookedWeight *float64) (nutrition.Nutrition, float64, error) {
	size := BatchSize(ings, cookedWeight)
	if len(ings) == 0 || size <= 0 {
		return nutrition.Nutrition{}, 0, ErrEmptyRecipe
	}
	var total nutrition.Nutrition
	for _, ing := range ings {
		n := IngredientNutrition(ing)
		total.Calories += n.Calories
		total.Protein += n.Protein
		total.Carbs += n.Carbs
		total.Fat += n.Fat
		total.Fiber += n.Fiber
		total.Sodium += n.Sodium
	}
	k := 100 / size
	return nutrition.Nutrition{
		Calories: total.Calories * k, Protein: total.Protein * k, Carbs: total.Carbs * k,
		Fat: total.Fat * k, Fiber: total.Fiber * k, Sodium: total.Sodium * k,
	}, size, nil
}

// DefaultServingSize is a recipe's serving when the user has not chosen
// one: the whole batch for a drink, 100 g for a solid.
func DefaultServingSize(form string, batchSize float64) float64 {
	if form == nutrition.FormLiquid {
		return batchSize
	}
	return 100
}

// effectiveServing is the chosen serving, else the default.
func effectiveServing(form string, batchSize float64, chosen *float64) float64 {
	if chosen != nil && *chosen > 0 {
		return *chosen
	}
	return DefaultServingSize(form, batchSize)
}
