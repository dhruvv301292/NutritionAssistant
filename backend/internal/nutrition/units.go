package nutrition

import (
	"errors"
	"fmt"
	"strings"
)

// Everyday units and how much of the food's basis unit one of them is (US
// measures). "oz" means fluid ounces for liquids and weight for solids.
var (
	gramsPer = map[string]float64{"g": 1, "kg": 1000, "oz": 28.3495, "lb": 453.592}
	mlPer    = map[string]float64{"ml": 1, "l": 1000, "oz": 29.5735, "tsp": 4.92892, "tbsp": 14.7868, "cup": 236.588}
)

var (
	ErrUnitMismatch  = errors.New("unit does not fit this food (weight vs volume)")
	ErrNoPieceSize   = errors.New("this food has no known size per piece")
	ErrNoServingSize = errors.New("this food has no known serving size")
	ErrUnknownUnit   = errors.New("unknown unit")
)

// unitAliases maps spelled-out and plural forms to the parse units.
var unitAliases = map[string]string{
	"gram": "g", "grams": "g", "kilogram": "kg", "kilograms": "kg", "kgs": "kg",
	"ounce": "oz", "ounces": "oz", "fl oz": "oz", "fl. oz": "oz", "floz": "oz", "fluid ounce": "oz", "fluid ounces": "oz",
	"pound": "lb", "pounds": "lb", "lbs": "lb",
	"milliliter": "ml", "milliliters": "ml", "millilitre": "ml", "millilitres": "ml",
	"liter": "l", "liters": "l", "litre": "l", "litres": "l",
	"teaspoon": "tsp", "teaspoons": "tsp", "tablespoon": "tbsp", "tablespoons": "tbsp", "cups": "cup",
	"servings": "serving", "scoop": "serving", "scoops": "serving", "portion": "serving", "portions": "serving",
	"batches": "batch",
}

// NormalizeUnit maps the unit the AI returned onto a unit ToBasis knows.
// The model sometimes answers outside its list ("can", "grams", "Tbsp"):
// spelled-out and plural measures become their short form, and any other
// word (can, bottle, bar, slice) is a container or piece, so count.
func NormalizeUnit(unit string) string {
	u := strings.ToLower(strings.TrimSpace(unit))
	if u == "count" || u == "serving" || u == "batch" {
		return u
	}
	if _, ok := gramsPer[u]; ok {
		return u
	}
	if _, ok := mlPer[u]; ok {
		return u
	}
	if short, ok := unitAliases[u]; ok {
		return short
	}
	return "count"
}

// ToBasis converts a parsed quantity into the food's basis unit (g for
// solids, ml for liquids). Weights (g, kg, oz, lb) fit solids; volumes (ml,
// l, oz as fluid ounces, tsp, tbsp, cup) fit liquids; count needs PieceSize
// serving needs ServingSize, and batch (recipes only) is a share of ServingSize.
func ToBasis(quantity float64, unit string, food Food) (float64, error) {
	switch unit {
	case "count":
		if food.PieceSize == nil {
			return 0, ErrNoPieceSize
		}
		return quantity * *food.PieceSize, nil
	case "batch":
		// A recipe's ServingSize is its whole cooked batch.
		if !food.IsRecipe {
			return 0, fmt.Errorf("%w: batch only fits a saved recipe", ErrUnitMismatch)
		}
		if food.ServingSize == nil {
			return 0, ErrNoServingSize
		}
		return quantity * *food.ServingSize, nil
	case "serving":
		if food.IsRecipe {
			return 0, fmt.Errorf("%w: a recipe is measured in batches, not servings", ErrUnitMismatch)
		}
		if food.ServingSize == nil {
			return 0, ErrNoServingSize
		}
		return quantity * *food.ServingSize, nil
	}
	table := gramsPer
	if food.Unit == UnitML {
		table = mlPer
	}
	if per, ok := table[unit]; ok {
		return quantity * per, nil
	}
	if _, weight := gramsPer[unit]; weight {
		return 0, fmt.Errorf("%w: %s for a food measured in %s", ErrUnitMismatch, unit, food.Unit)
	}
	if _, volume := mlPer[unit]; volume {
		return 0, fmt.Errorf("%w: %s for a food measured in %s", ErrUnitMismatch, unit, food.Unit)
	}
	return 0, fmt.Errorf("%w: %q", ErrUnknownUnit, unit)
}

// PerServingToPer100 converts label values for one serving of servingSize
// (g or ml) into per-100 values.
func PerServingToPer100(perServing Nutrition, servingSize float64) (Nutrition, error) {
	if servingSize <= 0 {
		return Nutrition{}, errors.New("serving size must be greater than 0")
	}
	k := 100 / servingSize
	return Nutrition{
		Calories: perServing.Calories * k,
		Protein:  perServing.Protein * k,
		Carbs:    perServing.Carbs * k,
		Fat:      perServing.Fat * k,
		Fiber:    perServing.Fiber * k,
		Sodium:   perServing.Sodium * k,
	}, nil
}
