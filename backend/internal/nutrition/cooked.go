package nutrition

import "strings"

// CookedWords are the preparations that mean "weighed after cooking".
var CookedWords = []string{"cooked", "roasted", "boiled", "grilled", "baked", "braised", "steamed", "fried", "broiled", "poached"}

// Words splits s into lowercase words (letters and digits only).
func Words(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9')
	})
}

// IsCookedWord reports whether s contains one of CookedWords as a whole
// word ("cooked", "Grilled chicken"), not inside another ("uncooked").
func IsCookedWord(s string) bool {
	for _, w := range Words(s) {
		for _, c := range CookedWords {
			if w == c {
				return true
			}
		}
	}
	return false
}

// CookedPer100 converts raw per-100 g values to per-100 g cooked, where
// yield = cooked weight / raw weight (0.75: 100 g cooked came from 133 g raw).
func CookedPer100(raw Nutrition, yield float64) Nutrition {
	return Nutrition{
		Calories: raw.Calories / yield, Protein: raw.Protein / yield, Carbs: raw.Carbs / yield,
		Fat: raw.Fat / yield, Fiber: raw.Fiber / yield, Sodium: raw.Sodium / yield,
	}
}
