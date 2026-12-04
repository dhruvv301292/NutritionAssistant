package meals

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

var ErrInvalidSlot = errors.New("slot must be one of breakfast, lunch, dinner, snack")
var ErrInvalidLoggedAt = errors.New("logged_at must not be in the future")

// Allowance for clock skew between the phone and the server.
const loggedAtSkew = 5 * time.Minute

var ErrMealNotFound = errors.New("meal not found")
var ErrMealItemNotFound = errors.New("item does not belong to this meal")
var ErrNoItems = errors.New("a meal must keep at least one item; delete the meal instead")
var ErrInvalidQuantity = errors.New("quantity must be greater than 0")
var ErrDuplicateItem = errors.New("each item may only be listed once")
var ErrInvalidItem = errors.New("each item needs exactly one of food_id or draft")

// titleGenerator is the subset of ai.Client Save depends on for the fun
// meal-title feature. Defined here so tests can fake it, same pattern as
// searcher/brandVerifier in matcher.go.
type titleGenerator interface {
	GenerateMealTitle(ctx context.Context, ingredients []string) (string, error)
}

// mealStore is the subset of *Repository the service uses.
type mealStore interface {
	Save(ctx context.Context, userID int, slot string, title *string, items []LogItem, loggedAt *time.Time) (Log, error)
	ListByUserAndDateRange(ctx context.Context, userID int, start, end string) ([]Log, error)
	Delete(ctx context.Context, userID, mealID int) error
	Update(ctx context.Context, userID, mealID int, slot string, items []ItemUpdate) error
	SuggestionCounts(ctx context.Context, userID, tzOffsetMinutes int) (days int, rows []SuggestionRow, err error)
	FirstLogDay(ctx context.Context, userID, tzOffsetMinutes int) (*string, error)
}

// foodStore is the subset of *foods.Service the service uses.
type foodStore interface {
	GetByID(ctx context.Context, id int) (nutrition.Food, error)
	GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error)
	CreateShared(ctx context.Context, draft nutrition.Food) (nutrition.Food, error)
}

type Service struct {
	repo        mealStore
	matcher     *Matcher
	foodService foodStore
	titleGen    titleGenerator
}

func NewService(repo *Repository, matcher *Matcher, foodService *foods.Service, titleGen titleGenerator) *Service {
	return &Service{repo: repo, matcher: matcher, foodService: foodService, titleGen: titleGen}
}

func (s *Service) Calculate(ctx context.Context, userID int, items []ItemRequest) CalculateResponse {
	results := s.matcher.ResolveItems(ctx, userID, items)

	total := nutrition.Nutrition{}
	for _, r := range results {
		if r.Nutrition != nil {
			total.Calories += r.Nutrition.Calories
			total.Protein += r.Nutrition.Protein
			total.Carbs += r.Nutrition.Carbs
			total.Fat += r.Nutrition.Fat
			total.Fiber += r.Nutrition.Fiber
			total.Sodium += r.Nutrition.Sodium
		}
	}

	return CalculateResponse{Items: results, Total: total}
}

// Save resolves every item and, only if every single one matched
// unambiguously and without error, persists the meal. Otherwise nothing is
// written and the caller gets back the same per-item diagnostics Calculate
// would have produced, so the client can show the user what needs fixing.
// Save logs a meal from items the client already resolved: a saved food
// (FoodID) or an unedited draft, which becomes a shared food here. Quantity
// is in the food's basis unit (g or ml). Other users' personal foods are
// rejected.
func (s *Service) Save(ctx context.Context, userID int, req SaveRequest) (Log, error) {
	if !ValidSlots[req.Slot] {
		return Log{}, ErrInvalidSlot
	}
	if len(req.Items) == 0 {
		return Log{}, ErrNoItems
	}
	if req.LoggedAt != nil && req.LoggedAt.After(time.Now().Add(loggedAtSkew)) {
		return Log{}, ErrInvalidLoggedAt
	}
	for _, it := range req.Items {
		if (it.FoodID == nil) == (it.Draft == nil) {
			return Log{}, ErrInvalidItem
		}
		if it.Quantity <= 0 {
			return Log{}, ErrInvalidQuantity
		}
	}

	// Resolve every referenced food before creating anything, so a foreign
	// or missing food fails the whole save with nothing written.
	resolved := make([]*nutrition.Food, len(req.Items))
	for i, it := range req.Items {
		if it.FoodID == nil {
			continue
		}
		food, err := s.foodService.GetByID(ctx, *it.FoodID)
		if errors.Is(err, foods.ErrNotFound) {
			return Log{}, foods.ErrFoodNotVisible
		}
		if err != nil {
			return Log{}, err
		}
		if food.OwnerUserID != nil && *food.OwnerUserID != userID {
			return Log{}, foods.ErrFoodNotVisible
		}
		resolved[i] = &food
	}

	logItems := make([]LogItem, 0, len(req.Items))
	ingredients := make([]string, 0, len(req.Items))
	for i, it := range req.Items {
		food := resolved[i]
		if food == nil {
			created, err := s.foodService.CreateShared(ctx, *it.Draft)
			if err != nil {
				return Log{}, err
			}
			food = &created
		}
		logItems = append(logItems, LogItem{FoodID: food.ID, Quantity: it.Quantity, Unit: food.Unit})
		ingredients = append(ingredients, titleIngredient(*food))
	}

	// Title generation is best-effort cosmetic flair, not part of the
	// nutrition pipeline's correctness — a failure here must never block
	// saving the actual meal.
	var title *string
	if s.titleGen != nil {
		if t, err := s.titleGen.GenerateMealTitle(ctx, ingredients); err == nil && t != "" {
			title = &t
		}
	}

	return s.repo.Save(ctx, userID, req.Slot, title, logItems, req.LoggedAt)
}

// Delete removes one of the user's meals.
func (s *Service) Delete(ctx context.Context, userID, mealID int) error {
	return s.repo.Delete(ctx, userID, mealID)
}

// Update edits a saved meal: its slot, the quantity of each item it keeps,
// and which items it keeps. Validation runs before touching the database.
// Nutrition isn't stored on items, so totals pick up the new quantities
// automatically the next time the day is read.
func (s *Service) Update(ctx context.Context, userID, mealID int, req UpdateRequest) error {
	if err := validateUpdate(req); err != nil {
		return err
	}
	return s.repo.Update(ctx, userID, mealID, req.Slot, req.Items)
}

func validateUpdate(req UpdateRequest) error {
	if !ValidSlots[req.Slot] {
		return ErrInvalidSlot
	}
	if len(req.Items) == 0 {
		return ErrNoItems
	}
	seen := make(map[int]bool, len(req.Items))
	for _, item := range req.Items {
		if item.Quantity <= 0 {
			return ErrInvalidQuantity
		}
		if seen[item.ID] {
			return ErrDuplicateItem
		}
		seen[item.ID] = true
	}
	return nil
}

// tzOffsetMinutes follows JS Date.getTimezoneOffset() convention: minutes
// the local zone is BEHIND UTC (e.g. UTC-5 => +300). Subtracting it from a
// UTC instant converts to local wall-clock time, and adding it converts back.
func (s *Service) Today(ctx context.Context, userID int, tzOffsetMinutes int) ([]Log, error) {
	localNow := time.Now().UTC().Add(-time.Duration(tzOffsetMinutes) * time.Minute)
	localDate := localNow.Format("2006-01-02")
	logs, err := s.dailySummaryLogs(ctx, userID, localDate, tzOffsetMinutes)
	if err != nil {
		return nil, err
	}
	return s.hydrate(ctx, logs)
}

func (s *Service) dailySummaryLogs(ctx context.Context, userID int, date string, tzOffsetMinutes int) ([]Log, error) {
	localStart, err := time.Parse("2006-01-02", date)
	if err != nil {
		return nil, fmt.Errorf("invalid date %q, expected YYYY-MM-DD", date)
	}
	localEnd := localStart.AddDate(0, 0, 1)

	offset := time.Duration(tzOffsetMinutes) * time.Minute
	utcStart := localStart.Add(offset)
	utcEnd := localEnd.Add(offset)

	return s.repo.ListByUserAndDateRange(ctx, userID, utcStart.Format("2006-01-02T15:04:05"), utcEnd.Format("2006-01-02T15:04:05"))
}

func (s *Service) DailySummary(ctx context.Context, userID int, date string, tzOffsetMinutes int) (DailySummary, error) {
	logs, err := s.dailySummaryLogs(ctx, userID, date, tzOffsetMinutes)
	if err != nil {
		return DailySummary{}, err
	}
	logs, err = s.hydrate(ctx, logs)
	if err != nil {
		return DailySummary{}, err
	}

	total := nutrition.Nutrition{}
	for _, log := range logs {
		for _, item := range log.Items {
			if item.Nutrition == nil {
				continue
			}
			total.Calories += item.Nutrition.Calories
			total.Protein += item.Nutrition.Protein
			total.Carbs += item.Nutrition.Carbs
			total.Fat += item.Nutrition.Fat
			total.Fiber += item.Nutrition.Fiber
			total.Sodium += item.Nutrition.Sodium
		}
	}

	return DailySummary{Date: date, Total: total, Meals: logs}, nil
}

// hydrate looks up each item's food record (by current data, not a
// point-in-time snapshot — see CLAUDE.md's cache-aside notes) and computes
// its nutrition, so callers can display food names/macros without a second
// round trip.
func (s *Service) hydrate(ctx context.Context, logs []Log) ([]Log, error) {
	for i := range logs {
		for j := range logs[i].Items {
			item := &logs[i].Items[j]
			// The user's corrected copy of the food, if they made one after
			// logging this meal.
			food, err := s.foodService.GetForUser(ctx, logs[i].UserID, item.FoodID)
			if err != nil {
				continue
			}
			item.Food = &food
			// Quantities are stored in the food's basis; use the food's
			// current unit so flipping a personal food between g and ml
			// (a relabel, per spec) doesn't break past items.
			calculated, err := nutrition.CalculateNutrition(food, item.Quantity, food.Unit)
			if err != nil {
				continue
			}
			item.Nutrition = &calculated
		}
	}
	return logs, nil
}

// FirstLogDay is the local date of the user's earliest meal (nil if none);
// History uses it to limit how far back it goes.
func (s *Service) FirstLogDay(ctx context.Context, userID, tzOffsetMinutes int) (*string, error) {
	return s.repo.FirstLogDay(ctx, userID, tzOffsetMinutes)
}
