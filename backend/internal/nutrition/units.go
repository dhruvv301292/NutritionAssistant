package nutrition

import (
	"errors"
	"fmt"
)

const gramsPerOunce = 28.3495

var (
	ErrUnitMismatch  = errors.New("unit does not fit this food (weight vs volume)")
	ErrNoPieceSize   = errors.New("this food has no known size per piece")
	ErrNoServingSize = errors.New("this food has no known serving size")
	ErrUnknownUnit   = errors.New("unknown unit")
)

// ToBasis converts a parsed quantity into the food's basis unit (g for
// solids, ml for liquids). Accepted units: g, ml, oz (solids only), count
// (needs PieceSize) and serving (needs ServingSize).
func ToBasis(quantity float64, unit string, food Food) (float64, error) {
	switch unit {
	case UnitG, UnitML:
		if unit != food.Unit {
			return 0, fmt.Errorf("%w: %s for a food measured in %s", ErrUnitMismatch, unit, food.Unit)
		}
		return quantity, nil
	case "oz":
		if food.Unit != UnitG {
			return 0, fmt.Errorf("%w: oz for a food measured in %s", ErrUnitMismatch, food.Unit)
		}
		return quantity * gramsPerOunce, nil
	case "count":
		if food.PieceSize == nil {
			return 0, ErrNoPieceSize
		}
		return quantity * *food.PieceSize, nil
	case "serving":
		if food.ServingSize == nil {
			return 0, ErrNoServingSize
		}
		return quantity * *food.ServingSize, nil
	default:
		return 0, fmt.Errorf("%w: %q", ErrUnknownUnit, unit)
	}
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
