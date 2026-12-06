package nutrition

const (
	UnitG      = "g"
	UnitML     = "ml"
	FormSolid  = "solid"
	FormLiquid = "liquid"
)

// Food values are always per UnitQuantity (100) of Unit: per 100 g for
// solids, per 100 ml for liquids. OwnerUserID is nil for shared foods; a
// personal copy also has BasedOnFoodID pointing at the shared food.
type Food struct {
	ID            int      `json:"id"`
	Name          string   `json:"name"`
	Brand         *string  `json:"brand,omitempty"`
	Calories      float64  `json:"calories"`
	Protein       float64  `json:"protein"`
	Carbs         float64  `json:"carbs"`
	Fat           float64  `json:"fat"`
	Fiber         float64  `json:"fiber"`
	Sodium        float64  `json:"sodium"`
	Form          string   `json:"form"`
	Unit          string   `json:"unit"`
	UnitQuantity  float64  `json:"unitquantity"`
	ServingSize   *float64 `json:"serving_size,omitempty"`
	PieceSize     *float64 `json:"piece_size,omitempty"`
	Source        string   `json:"source"`
	OwnerUserID   *int     `json:"owner_user_id,omitempty"`
	BasedOnFoodID *int     `json:"based_on_food_id,omitempty"`
	// Set on a cooked version: the raw food it is cooked from and the
	// cooked weight / raw weight ratio its values are derived with.
	CookedFromFoodID *int     `json:"cooked_from_food_id,omitempty"`
	CookedYield      *float64 `json:"cooked_yield,omitempty"`
	// IsRecipe marks a personal food whose values are computed from a
	// recipe's ingredients.
	IsRecipe bool `json:"is_recipe,omitempty"`
	// BatchSize is a recipe food's whole batch (g or ml); nil otherwise.
	// Its ServingSize is the recipe's serving.
	BatchSize *float64 `json:"batch_size,omitempty"`
	// Where a draft's values came from (debugging aid, not stored): the
	// page URL an AI lookup read them from, LookupSourceLabel for a label
	// photo, or nil for a pure AI estimate.
	LookupSource *string `json:"lookup_source,omitempty"`
}

// LookupSourceLabel marks a draft read from a nutrition label photo.
const LookupSourceLabel = "label"

// UnitForForm returns the basis unit for a food form: g for solids, ml for
// liquids.
func UnitForForm(form string) string {
	if form == FormLiquid {
		return UnitML
	}
	return UnitG
}

type Nutrition struct {
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
	Fiber    float64 `json:"fiber"`
	Sodium   float64 `json:"sodium"`
}

func (n *Nutrition) Add(food Food, quantityConsumed float64) {
	n.Calories += (food.Calories / food.UnitQuantity) * quantityConsumed
	n.Protein += (food.Protein / food.UnitQuantity) * quantityConsumed
	n.Carbs += (food.Carbs / food.UnitQuantity) * quantityConsumed
	n.Fat += (food.Fat / food.UnitQuantity) * quantityConsumed
	n.Fiber += (food.Fiber / food.UnitQuantity) * quantityConsumed
	n.Sodium += (food.Sodium / food.UnitQuantity) * quantityConsumed
}

type CalculateNutritionRequest struct {
	FoodName string  `json:"food_name"`
	Quantity float64 `json:"quantity"`
	Unit     string  `json:"unit"`
}
