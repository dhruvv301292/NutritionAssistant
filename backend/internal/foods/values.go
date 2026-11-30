package foods

import "github.com/dhruvv301292/nutrichat/internal/nutrition"

// Values is what a user can set on their own version of a food: its form
// (which fixes g vs ml), sizes, and nutrients per 100 g / 100 ml.
type Values struct {
	Form        string
	ServingSize *float64
	PieceSize   *float64
	Per100      nutrition.Nutrition
}

// args returns the SQL arguments in the column order the repository's
// insert/update statements use: calories..sodium, form, unit,
// serving_size, piece_size.
func (v Values) args() []any {
	return []any{v.Per100.Calories, v.Per100.Protein, v.Per100.Carbs, v.Per100.Fat, v.Per100.Fiber, v.Per100.Sodium,
		v.Form, nutrition.UnitForForm(v.Form), v.ServingSize, v.PieceSize}
}
