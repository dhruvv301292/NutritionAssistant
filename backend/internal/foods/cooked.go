package foods

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// ErrNoYield means no usable cooked/raw ratio is known for a food, so it
// gets no cooked version (callers fall back to the generic cooked lookup).
var ErrNoYield = errors.New("no cooked yield")

// Accepted cooked weight / raw weight ratios.
const (
	MinCookedYield = 0.2
	MaxCookedYield = 5.0
)

// YieldEstimator suggests a typical cooked/raw weight ratio for a food (the
// AI); it only supplies the number, the math stays here.
type YieldEstimator interface {
	EstimateCookedYield(ctx context.Context, foodName string) (float64, error)
}

// defaultYields are fixed ratios chosen by the user, checked in order
// against the raw food's name as whole words.
var defaultYields = []struct {
	words string
	yield float64
}{
	{"ground chicken", 0.75},
	{"rice", 3.0},
}

// DefaultCookedYield returns the fixed ratio for a raw food's name, if any.
func DefaultCookedYield(rawName string) (float64, bool) {
	name := " " + strings.Join(nutrition.Words(rawName), " ") + " "
	for _, d := range defaultYields {
		if strings.Contains(name, " "+d.words+" ") {
			return d.yield, true
		}
	}
	return 0, false
}

func validYield(y float64) bool { return y >= MinCookedYield && y <= MaxCookedYield }

// SetYieldEstimator sets where ratios for foods without a default come from.
func (s *Service) SetYieldEstimator(e YieldEstimator) { s.yields = e }

// CookedVersion returns userID's cooked version of their raw food, creating
// it (with the default ratio, else the estimator's) the first time.
func (s *Service) CookedVersion(ctx context.Context, userID int, raw nutrition.Food) (nutrition.Food, error) {
	if raw.Form != nutrition.FormSolid {
		return nutrition.Food{}, ErrNoYield
	}
	existing, err := s.repo.GetCookedVersion(ctx, userID, raw.ID)
	if err == nil {
		return existing, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return nutrition.Food{}, err
	}
	yield, ok := DefaultCookedYield(raw.Name)
	if !ok {
		if s.yields == nil {
			return nutrition.Food{}, ErrNoYield
		}
		yield, err = s.yields.EstimateCookedYield(ctx, raw.Name)
		if err != nil {
			log.Printf("cooked yield estimate for %q: %v", raw.Name, err)
			return nutrition.Food{}, ErrNoYield
		}
		if !validYield(yield) {
			return nutrition.Food{}, ErrNoYield
		}
	}
	return s.repo.UpsertCookedVersion(ctx, userID, raw, yield)
}

// SetCookedYield changes the ratio of userID's cooked version cookedID and
// recomputes its values from the raw food.
func (s *Service) SetCookedYield(ctx context.Context, userID, cookedID int, yield float64) (nutrition.Food, error) {
	if !validYield(yield) {
		return nutrition.Food{}, fmt.Errorf("%w: ratio must be between %v and %v", ErrInvalidValues, MinCookedYield, MaxCookedYield)
	}
	cooked, err := s.repo.SetCookedYield(ctx, userID, cookedID, yield)
	if err != nil {
		return nutrition.Food{}, err
	}
	// Recipes that use the cooked version as an ingredient follow its new
	// values (a recipe's own ratio on a raw ingredient does not change).
	if s.recipes != nil {
		if err := s.recipes.SyncForFood(ctx, userID, cooked.ID); err != nil {
			return nutrition.Food{}, err
		}
	}
	return cooked, nil
}

// GetVisible is food id as userID sees it (their corrected copy if any),
// or ErrNotFound if it belongs to another user.
func (s *Service) GetVisible(ctx context.Context, userID, id int) (nutrition.Food, error) {
	f, err := s.repo.GetForUser(ctx, userID, id)
	if err != nil {
		return nutrition.Food{}, err
	}
	if f.OwnerUserID != nil && *f.OwnerUserID != userID {
		return nutrition.Food{}, ErrNotFound
	}
	return f, nil
}

// SaveLabelFood saves a food read from the user's own label photo as their
// user-only food (updating it if they already have one of that brand and
// name), keeping its cooked version in step.
func (s *Service) SaveLabelFood(ctx context.Context, userID int, draft nutrition.Food) (nutrition.Food, error) {
	if strings.TrimSpace(draft.Name) == "" {
		return nutrition.Food{}, fmt.Errorf("%w: label food needs a name", ErrInvalidValues)
	}
	v := Values{Form: draft.Form, ServingSize: positiveOrNil(draft.ServingSize), PieceSize: positiveOrNil(draft.PieceSize),
		Per100: nutrition.Nutrition{Calories: draft.Calories, Protein: draft.Protein, Carbs: draft.Carbs,
			Fat: draft.Fat, Fiber: draft.Fiber, Sodium: draft.Sodium}}
	saved, err := s.repo.InsertUserOnly(ctx, userID, draft.Name, draft.Brand, v)
	if err != nil {
		return nutrition.Food{}, err
	}
	if err := s.repo.SyncCookedVersion(ctx, userID, saved.ID); err != nil {
		return nutrition.Food{}, err
	}
	if err := s.syncRecipes(ctx, userID, saved.ID); err != nil {
		return nutrition.Food{}, err
	}
	return saved, nil
}
