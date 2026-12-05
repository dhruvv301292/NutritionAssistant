package foods

import (
	"context"
	"errors"
	"log"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// ExternalLookup is the subset of a fooddata client's behavior the service
// depends on. Defined here (not in fooddata) so tests can supply a fake
// without hitting real external APIs, and so fooddata doesn't need to
// depend on this package — main.go adapts the concrete provider clients to
// this shape when wiring the service up.
type ExternalLookup interface {
	Lookup(ctx context.Context, query string) (*ExternalResult, error)
}

// ExternalResult mirrors fooddata.Result. Declared here rather than
// importing the fooddata package directly, so foods doesn't depend on the
// concrete provider clients — main.go wires concrete *fooddata.USDAClient /
// *fooddata.FatSecretClient in, since both already satisfy this shape.
type ExternalResult struct {
	Name     string
	Calories float64
	Protein  float64
	Carbs    float64
	Fat      float64
	Fiber    float64
	Sodium   float64
	// Values above are per 100 g (solid) or per 100 ml (liquid).
	Form        string
	ServingSize *float64
	PieceSize   *float64
	// Source is the provider name stored on the food: llm, usda, fatsecret.
	Source string
	// LookupSource is the page the values were read from (nil: estimated).
	LookupSource *string
}

// store is the subset of *Repository the service uses, so tests can fake it.
type store interface {
	GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error)
	SearchWithScore(ctx context.Context, userID int, query string, excludeRecipes bool) ([]ScoredFood, error)
	SearchBranded(ctx context.Context, userID int, brand, productName string, excludeRecipes bool) ([]ScoredFood, error)
	GetByID(ctx context.Context, id int) (nutrition.Food, error)
	InsertShared(ctx context.Context, f nutrition.Food) (nutrition.Food, error)
	InsertSharedFromUser(ctx context.Context, f nutrition.Food) (nutrition.Food, bool, error)
	UpsertCopy(ctx context.Context, userID, baseFoodID int, v Values) (nutrition.Food, error)
	InsertUserOnly(ctx context.Context, userID int, name string, brand *string, v Values) (nutrition.Food, error)
	UpdateOwned(ctx context.Context, userID, foodID int, v Values) (nutrition.Food, error)
	GetCookedVersion(ctx context.Context, userID, rawID int) (nutrition.Food, error)
	UpsertCookedVersion(ctx context.Context, userID int, raw nutrition.Food, yield float64) (nutrition.Food, error)
	SetCookedYield(ctx context.Context, userID, cookedID int, yield float64) (nutrition.Food, error)
	SyncCookedVersion(ctx context.Context, userID, rawID int) error
}

// RecipeSyncer keeps recipes' linked foods in step when an ingredient
// food's values change (recipes.Repository). Defined here so foods does not
// depend on recipes.
type RecipeSyncer interface {
	SyncForFood(ctx context.Context, userID, foodID int) error
	Repoint(ctx context.Context, userID, fromFoodID, toFoodID int) error
}

type Service struct {
	repo      store
	providers []ExternalLookup
	yields    YieldEstimator
	recipes   RecipeSyncer
}

// SetRecipeSyncer sets who recomputes recipes after a food's values change.
func (s *Service) SetRecipeSyncer(r RecipeSyncer) { s.recipes = r }

// syncRecipes recomputes userID's recipes that use foodID or its cooked
// version (whose values derive from foodID).
func (s *Service) syncRecipes(ctx context.Context, userID, foodID int) error {
	if s.recipes == nil {
		return nil
	}
	if err := s.recipes.SyncForFood(ctx, userID, foodID); err != nil {
		return err
	}
	return s.syncCookedVersionRecipes(ctx, userID, foodID)
}

func (s *Service) syncCookedVersionRecipes(ctx context.Context, userID, rawID int) error {
	if s.recipes == nil {
		return nil
	}
	cooked, err := s.repo.GetCookedVersion(ctx, userID, rawID)
	if errors.Is(err, ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.recipes.SyncForFood(ctx, userID, cooked.ID)
}

func NewService(repo *Repository, providers ...ExternalLookup) *Service {
	return &Service{repo: repo, providers: providers}
}

func (s *Service) GetByID(ctx context.Context, id int) (nutrition.Food, error) {
	return s.repo.GetByID(ctx, id)
}

// GetForUser is the food as this user sees it: their corrected copy of it
// if they have one.
func (s *Service) GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error) {
	return s.repo.GetForUser(ctx, userID, id)
}

// FetchExternal tries each configured external food database in order and
// returns the first hit as an unconfirmed nutrition.Food (ID 0, not
// persisted). Callers must show this to the user for review/edit and save
// it via Create only once confirmed — see the Create doc comment for why.
// brand, if non-empty, is stamped onto the returned draft so a subsequent
// Create persists it as a proper branded row rather than losing that
// context (the LLM/external provider only sees the combined query string,
// not a structured brand field).
func (s *Service) FetchExternal(ctx context.Context, query, brand string) *nutrition.Food {
	for _, provider := range s.providers {
		result, err := provider.Lookup(ctx, query)
		if err != nil {
			log.Printf("fooddata provider lookup failed for %q: %v", query, err)
			continue
		}
		if result == nil {
			continue
		}

		form := result.Form
		if form != nutrition.FormLiquid {
			form = nutrition.FormSolid
		}
		food := nutrition.Food{
			Name:         result.Name,
			Calories:     result.Calories,
			Protein:      result.Protein,
			Carbs:        result.Carbs,
			Fat:          result.Fat,
			Fiber:        result.Fiber,
			Sodium:       result.Sodium,
			Form:         form,
			Unit:         nutrition.UnitForForm(form),
			UnitQuantity: 100,
			ServingSize:  positiveOrNil(result.ServingSize),
			PieceSize:    positiveOrNil(result.PieceSize),
			Source:       result.Source,
			LookupSource: result.LookupSource,
		}
		if brand != "" {
			food.Brand = &brand
		}
		return &food
	}
	return nil
}

// Resolve is the read-only lookup path for an already-logged-food query:
// Postgres only. Unlike the old ResolveOrFetch, this never reaches out to
// external providers or writes anything — matcher.resolveItem calls
// FetchExternal separately when this comes up empty, so it can surface the
// result as an unconfirmed draft instead of silently trusting it.
// excludeRecipes leaves out recipe foods (for recipe ingredients).
func (s *Service) Resolve(ctx context.Context, userID int, query string, excludeRecipes bool) ([]ScoredFood, error) {
	return s.repo.SearchWithScore(ctx, userID, strings.TrimSpace(query), excludeRecipes)
}

// ResolveBranded is the read-only two-stage lookup for a query that
// specifies a brand: candidate generation via combined brand+name trigram
// similarity, with each candidate's brand-only similarity carried alongside
// so the caller (Matcher) can apply the hard brand filter / ambiguous-zone
// LLM-verification logic — see repository.SearchBranded's doc comment for
// why that decision doesn't belong here.
func (s *Service) ResolveBranded(ctx context.Context, userID int, brand, productName string, excludeRecipes bool) ([]ScoredFood, error) {
	return s.repo.SearchBranded(ctx, userID, strings.TrimSpace(brand), strings.TrimSpace(productName), excludeRecipes)
}
