package meals

import (
	"time"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

type ItemRequest struct {
	FoodName    string  `json:"food_name"`
	Quantity    float64 `json:"quantity"`
	Unit        string  `json:"unit"`
	Preparation *string `json:"preparation,omitempty"`
	Brand       *string `json:"brand,omitempty"`
	// The AI's weight estimate for a volume (e.g. 2 tbsp of peanut butter
	// ≈ 32 g), used only when the matched food is measured by weight.
	EstimatedGrams *float64 `json:"estimated_grams,omitempty"`
}

type CalculateRequest struct {
	Items []ItemRequest `json:"items"`
}

// ItemResult is one parsed food after matching. Quantity/Unit are in the
// matched food's basis (g for solids, ml for liquids); ParsedQuantity/
// ParsedUnit are what the user said. Exactly one of MatchedFood (a saved
// food), Draft (an unsaved AI/external food) or Candidates (ambiguous) is
// usually set; ErrorKind explains a problem on the item.
type ItemResult struct {
	FoodName       string               `json:"food_name"`
	Brand          *string              `json:"brand,omitempty"`
	Quantity       float64              `json:"quantity"`
	Unit           string               `json:"unit"`
	ParsedQuantity float64              `json:"parsed_quantity"`
	ParsedUnit     string               `json:"parsed_unit"`
	MatchedFood    *nutrition.Food      `json:"matched_food,omitempty"`
	Draft          *nutrition.Food      `json:"draft,omitempty"`
	Nutrition      *nutrition.Nutrition `json:"nutrition,omitempty"`
	Ambiguous      bool                 `json:"ambiguous"`
	Candidates     []Candidate          `json:"candidates,omitempty"`
	Error          string               `json:"error,omitempty"`
	ErrorKind      string               `json:"error_kind,omitempty"`
}

// Candidate is one option for an ambiguous item, with the item's quantity
// already converted for that food.
type Candidate struct {
	Food      nutrition.Food       `json:"food"`
	Quantity  float64              `json:"quantity"`
	Unit      string               `json:"unit"`
	Nutrition *nutrition.Nutrition `json:"nutrition,omitempty"`
	Error     string               `json:"error,omitempty"`
}

const (
	ErrorKindUnitConversion = "unit_conversion"
	ErrorKindNotFound       = "not_found"
	ErrorKindLookupFailed   = "lookup_failed"
)

type CalculateResponse struct {
	Items []ItemResult        `json:"items"`
	Total nutrition.Nutrition `json:"total"`
}

type Log struct {
	ID       int       `json:"id"`
	UserID   int       `json:"user_id"`
	LoggedAt time.Time `json:"logged_at"`
	Slot     string    `json:"slot"`
	// Title is a short fun name generated from the meal's ingredients at
	// save time (e.g. "Whey Coke Float" for diet coke + whey protein) —
	// nullable since older rows predate this column.
	Title *string `json:"title,omitempty"`
	// Backdated meals were added to a past day after the fact; their
	// time of day isn't known.
	Backdated bool      `json:"backdated"`
	Items     []LogItem `json:"items"`
}

type LogItem struct {
	ID        int                  `json:"id"`
	FoodID    int                  `json:"food_id"`
	Food      *nutrition.Food      `json:"food,omitempty"`
	Quantity  float64              `json:"quantity"`
	Unit      string               `json:"unit"`
	Nutrition *nutrition.Nutrition `json:"nutrition,omitempty"`
}

// SaveItem is one food in a meal being logged: a saved food (FoodID) or an
// unsaved draft, with Quantity in that food's basis unit (g or ml).
type SaveItem struct {
	FoodID   *int            `json:"food_id"`
	Draft    *nutrition.Food `json:"draft"`
	Quantity float64         `json:"quantity"`
}

type SaveRequest struct {
	Slot  string     `json:"slot"`
	Items []SaveItem `json:"items"`
	// LoggedAt, when set, logs the meal to a past day (History "Add meal"):
	// the client sends local noon of that date. Such meals are flagged
	// Backdated and shown without a time.
	LoggedAt *time.Time `json:"logged_at,omitempty"`
}

var ValidSlots = map[string]bool{
	"breakfast": true,
	"lunch":     true,
	"dinner":    true,
	"snack":     true,
}

type DailySummary struct {
	Date  string              `json:"date"`
	Total nutrition.Nutrition `json:"total"`
	Meals []Log               `json:"meals"`
}

// ItemUpdate is one existing meal_log_items row to keep, with its new
// quantity. Items of the meal that aren't listed are removed.
type ItemUpdate struct {
	ID       int     `json:"id"`
	Quantity float64 `json:"quantity"`
}

type UpdateRequest struct {
	Slot  string       `json:"slot"`
	Items []ItemUpdate `json:"items"`
}

// SuggestionRow is one of the user's most-logged foods for a slot, with
// the amount they used last time (see Repository.SuggestionCounts).
type SuggestionRow struct {
	Slot     string
	FoodID   int
	Quantity float64
	Unit     string
}

// Suggestion is a usual food offered in Log a meal.
type Suggestion struct {
	Food     nutrition.Food `json:"food"`
	Quantity float64        `json:"quantity"`
	Unit     string         `json:"unit"`
}

// SuggestionsResponse lists usual foods per slot. Eligible is false (and the
// lists empty) until the user has logged meals on SuggestionMinDays days.
type SuggestionsResponse struct {
	Eligible bool                    `json:"eligible"`
	Slots    map[string][]Suggestion `json:"slots"`
}
