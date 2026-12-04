package foods

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

var (
	// ErrInvalidValues covers bad input to SaveValues: unknown form,
	// serving size <= 0, a negative nutrient, or not exactly one of
	// BaseFoodID / Draft.
	ErrInvalidValues = errors.New("invalid food values")
	// ErrFoodNotVisible is returned for a food the caller may not use
	// (another user's personal food).
	ErrFoodNotVisible = errors.New("food not found")
)

// SaveValuesRequest is the values editor's Save: label values for one
// serving, applied to an existing food (BaseFoodID) or an unsaved draft.
type SaveValuesRequest struct {
	BaseFoodID  *int                `json:"base_food_id"`
	Draft       *nutrition.Food     `json:"draft"`
	Form        string              `json:"form"`
	ServingSize float64             `json:"serving_size"`
	PerServing  nutrition.Nutrition `json:"per_serving"`
}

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

// SaveValues applies the spec's saving rules for an edited food:
//   - an unsaved draft becomes a personal food only (the rejected AI/external
//     values are never saved as shared);
//   - a shared food gets the user's one personal copy (created or updated);
//   - a food the user already owns is updated in place.
func (s *Service) SaveValues(ctx context.Context, userID int, req SaveValuesRequest) (nutrition.Food, error) {
	if (req.BaseFoodID == nil) == (req.Draft == nil) {
		return nutrition.Food{}, fmt.Errorf("%w: give exactly one of base_food_id or draft", ErrInvalidValues)
	}
	if req.Form != nutrition.FormSolid && req.Form != nutrition.FormLiquid {
		return nutrition.Food{}, fmt.Errorf("%w: form must be solid or liquid", ErrInvalidValues)
	}
	n := req.PerServing
	if n.Calories < 0 || n.Protein < 0 || n.Carbs < 0 || n.Fat < 0 || n.Fiber < 0 || n.Sodium < 0 {
		return nutrition.Food{}, fmt.Errorf("%w: nutrients cannot be negative", ErrInvalidValues)
	}
	per100, err := nutrition.PerServingToPer100(n, req.ServingSize)
	if err != nil {
		return nutrition.Food{}, fmt.Errorf("%w: %v", ErrInvalidValues, err)
	}
	serving := req.ServingSize
	v := Values{Form: req.Form, ServingSize: &serving, Per100: per100}

	if req.Draft != nil {
		if strings.TrimSpace(req.Draft.Name) == "" {
			return nutrition.Food{}, fmt.Errorf("%w: draft needs a name", ErrInvalidValues)
		}
		v.PieceSize = positiveOrNil(req.Draft.PieceSize)
		return s.repo.InsertUserOnly(ctx, userID, req.Draft.Name, req.Draft.Brand, v)
	}

	base, err := s.repo.GetByID(ctx, *req.BaseFoodID)
	if errors.Is(err, ErrNotFound) {
		return nutrition.Food{}, ErrFoodNotVisible
	}
	if err != nil {
		return nutrition.Food{}, err
	}
	if base.CookedFromFoodID != nil {
		return nutrition.Food{}, fmt.Errorf("%w: a cooked version's values come from its raw food; edit that", ErrInvalidValues)
	}
	v.PieceSize = base.PieceSize
	var saved nutrition.Food
	switch {
	case base.OwnerUserID == nil:
		saved, err = s.repo.UpsertCopy(ctx, userID, base.ID, v)
	case *base.OwnerUserID == userID:
		saved, err = s.repo.UpdateOwned(ctx, userID, base.ID, v)
	default:
		return nutrition.Food{}, ErrFoodNotVisible
	}
	if err != nil {
		return nutrition.Food{}, err
	}
	// The user's cooked version of this food (if any) derives from it.
	if err := s.repo.SyncCookedVersion(ctx, userID, saved.ID); err != nil {
		return nutrition.Food{}, err
	}
	return saved, nil
}

// providerSources are the only sources a shared food may have.
var providerSources = map[string]bool{"llm": true, "usda": true, "fatsecret": true}

// positiveOrNil drops a size that isn't > 0 (models often send 0 for "none";
// the DB requires sizes > 0).
func positiveOrNil(v *float64) *float64 {
	if v == nil || !(*v > 0) {
		return nil
	}
	return v
}

// CreateShared saves an unedited draft as a shared food, visible to every
// user, so it validates what the client sent: a name, non-negative
// nutrients, a provider source (anything else becomes "llm"), and sizes > 0.
func (s *Service) CreateShared(ctx context.Context, draft nutrition.Food) (nutrition.Food, error) {
	if strings.TrimSpace(draft.Name) == "" {
		return nutrition.Food{}, fmt.Errorf("%w: draft needs a name", ErrInvalidValues)
	}
	if draft.Calories < 0 || draft.Protein < 0 || draft.Carbs < 0 || draft.Fat < 0 || draft.Fiber < 0 || draft.Sodium < 0 {
		return nutrition.Food{}, fmt.Errorf("%w: nutrients cannot be negative", ErrInvalidValues)
	}
	if !providerSources[draft.Source] {
		draft.Source = "llm"
	}
	if draft.Form != nutrition.FormLiquid {
		draft.Form = nutrition.FormSolid
	}
	draft.PieceSize = positiveOrNil(draft.PieceSize)
	draft.ServingSize = positiveOrNil(draft.ServingSize)
	return s.repo.InsertShared(ctx, draft)
}
