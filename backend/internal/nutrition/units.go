package nutrition

import (
	"errors"
	"fmt"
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

// ToBasis converts a parsed quantity into the food's basis unit (g for
// solids, ml for liquids). Weights (g, kg, oz, lb) fit solids; volumes (ml,
// l, oz as fluid ounces, tsp, tbsp, cup) fit liquids; count needs PieceSize
// and serving needs ServingSize.
func ToBasis(quantity float64, unit string, food Food) (float64, error) {
	switch unit {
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
