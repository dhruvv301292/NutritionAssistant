package nutrition

import "errors"

// Label is what was read off a nutrition label photo, numbers copied as
// printed (see ai.ReadLabel). FromLabel turns it into a per-100 food; the
// model never does that math.
type Label struct {
	Name  string
	Brand *string
	Form  string // solid | liquid
	// Basis is what the printed values are per: "serving", "piece" or "100".
	Basis string
	// BasisSize is the g or ml of one serving/piece; estimated by the model
	// when the label doesn't print it.
	BasisSize          *float64
	BasisSizeEstimated bool
	Calories           float64
	Protein            float64
	Carbs              float64
	Fat                float64
	Fiber              *float64
	SodiumMg           *float64
	SaltG              *float64 // labels that give salt instead of sodium
	PiecesPerPack      *float64
	// PiecesPerServing is how many pieces one serving is, when the label
	// says so ("Serving size 2 tortillas (52g)" → 2).
	PiecesPerServing *float64
	PackSize         *float64 // g or ml of the whole pack
	AmountQuantity   float64
	AmountUnit       string // g | ml | oz | count | serving | pack
	// AmountPreparation is how the amount was weighed when the user says
	// ("136 g of cooked ground chicken" → "cooked"); the label is as sold.
	AmountPreparation *string
}

var (
	ErrLabelNoBasisSize = errors.New("label basis size missing")
	ErrNoPackSize       = errors.New("this food has no known pack size")
)

// mgSodiumPerGramSalt: salt is about 39.4% sodium by weight.
const mgSodiumPerGramSalt = 1000 / 2.54

// FromLabel builds a per-100 draft food from a read label and converts the
// amount eaten to the food's g/ml. A food that can't be built returns
// ErrLabelNoBasisSize; an amount that can't be converted returns the food,
// quantity 0 and the conversion error.
func FromLabel(l Label) (Food, float64, error) {
	form := FormSolid
	if l.Form == FormLiquid {
		form = FormLiquid
	}
	values := Nutrition{
		Calories: l.Calories,
		Protein:  l.Protein,
		Carbs:    l.Carbs,
		Fat:      l.Fat,
		Fiber:    deref(l.Fiber),
	}
	switch {
	case l.SodiumMg != nil:
		values.Sodium = *l.SodiumMg
	case l.SaltG != nil:
		values.Sodium = *l.SaltG * mgSodiumPerGramSalt
	}

	labelSource := LookupSourceLabel
	food := Food{Name: l.Name, Brand: l.Brand, Form: form, Unit: UnitForForm(form), UnitQuantity: 100, Source: "llm", LookupSource: &labelSource}
	per100 := values
	if l.Basis != "100" {
		if l.BasisSize == nil || *l.BasisSize <= 0 {
			return Food{}, 0, ErrLabelNoBasisSize
		}
		size := *l.BasisSize
		var err error
		if per100, err = PerServingToPer100(values, size); err != nil {
			return Food{}, 0, err
		}
		if l.Basis == "piece" {
			food.PieceSize = &size
		} else {
			food.ServingSize = &size
			if l.PiecesPerServing != nil && *l.PiecesPerServing > 0 {
				piece := size / *l.PiecesPerServing
				food.PieceSize = &piece
			}
		}
	}
	food.Calories, food.Protein, food.Carbs = per100.Calories, per100.Protein, per100.Carbs
	food.Fat, food.Fiber, food.Sodium = per100.Fat, per100.Fiber, per100.Sodium

	q, err := labelAmount(l, food)
	if err != nil {
		return food, 0, err
	}
	return food, q, nil
}

func labelAmount(l Label, food Food) (float64, error) {
	if l.AmountUnit != "pack" {
		return ToBasis(l.AmountQuantity, l.AmountUnit, food)
	}
	switch {
	case l.PackSize != nil && *l.PackSize > 0:
		return l.AmountQuantity * *l.PackSize, nil
	case l.PiecesPerPack != nil && food.PieceSize != nil:
		return l.AmountQuantity * *l.PiecesPerPack * *food.PieceSize, nil
	default:
		return 0, ErrNoPackSize
	}
}

func deref(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}
