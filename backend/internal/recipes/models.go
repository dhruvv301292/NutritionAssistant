package recipes

import (
	"errors"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

var (
	// ErrNotFound is returned for a recipe that does not exist or belongs to
	// another user.
	ErrNotFound = errors.New("recipe not found")
	// ErrTitleTaken is returned when the user already has a recipe with this
	// title (case-insensitive).
	ErrTitleTaken = errors.New("recipe title already used")
)

// Recipe is a saved recipe with its ingredients and computed values. Per100
// is per 100 g (solid) or 100 ml (liquid) of finished batch; BatchSize is
// the batch weight or volume; ServingSize is the serving in effect (the
// user's, else DefaultServingSize).
type Recipe struct {
	ID          int                 `json:"id"`
	Title       string              `json:"title"`
	Form        string              `json:"form"`
	FoodID      int                 `json:"food_id"`
	Ingredients []Ingredient        `json:"ingredients"`
	BatchSize   float64             `json:"batch_size"`
	ServingSize float64             `json:"serving_size"`
	Per100      nutrition.Nutrition `json:"per_100"`
	// CookedWeight is the batch as the user weighed it after cooking (g or
	// ml); nil = estimated from the ingredients' cooking ratios.
	CookedWeight *float64 `json:"cooked_weight"`

	// chosenServing is recipes.serving_size (nil = default).
	chosenServing *float64
}

// IngredientRow is one stored ingredient line.
type IngredientRow struct {
	FoodID          int      `json:"food_id"`
	Quantity        float64  `json:"quantity"`
	CookedYield     *float64 `json:"cooked_yield"`
	EnteredQuantity *float64 `json:"entered_quantity"`
	EnteredUnit     *string  `json:"entered_unit"`
}
