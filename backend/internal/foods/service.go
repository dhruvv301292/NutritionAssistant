package foods

import (
	"context"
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
	Name            string
	Calories        float64
	Protein         float64
	Carbs           float64
	Fat             float64
	Fiber           float64
	Sodium          float64
	GramsPerServing *float64
	// Unit/UnitQuantity, when set, are used as-is instead of the
	// GramsPerServing-based inference below — the AI estimator picks these
	// itself (grams/100 vs count/1) rather than always defaulting to a
	// 100g basis.
	Unit         string
	UnitQuantity float64
}

// store is the subset of *Repository the service uses, so tests can fake it.
type store interface {
	List(ctx context.Context, userID int) ([]nutrition.Food, error)
	SearchWithScore(ctx context.Context, userID int, query string) ([]ScoredFood, error)
	SearchBranded(ctx context.Context, userID int, brand, productName string) ([]ScoredFood, error)
	GetByID(ctx context.Context, id int) (nutrition.Food, error)
	InsertShared(ctx context.Context, f nutrition.Food) (nutrition.Food, error)
	UpsertCopy(ctx context.Context, userID, baseFoodID int, v Values) (nutrition.Food, error)
	InsertUserOnly(ctx context.Context, userID int, name string, brand *string, v Values) (nutrition.Food, error)
	UpdateOwned(ctx context.Context, userID, foodID int, v Values) (nutrition.Food, error)
}

type Service struct {
	repo      store
	providers []ExternalLookup
}

func NewService(repo *Repository, providers ...ExternalLookup) *Service {
	return &Service{repo: repo, providers: providers}
}

// noUser is a placeholder caller ID that sees shared foods only. Used by
// call sites not yet threaded with a user (removed in Tasks 5 and 7).
const noUser = 0

func (s *Service) Search(ctx context.Context, query string) ([]nutrition.Food, error) {
	scored, err := s.repo.SearchWithScore(ctx, noUser, strings.TrimSpace(query))
	if err != nil {
		return nil, err
	}
	out := make([]nutrition.Food, len(scored))
	for i, sf := range scored {
		out[i] = sf.Food
	}
	return out, nil
}

func (s *Service) List(ctx context.Context) ([]nutrition.Food, error) {
	return s.repo.List(ctx, noUser)
}

func (s *Service) GetByID(ctx context.Context, id int) (nutrition.Food, error) {
	return s.repo.GetByID(ctx, id)
}

// createDuplicateThreshold is how similar a new branded food's "brand name"
// must be to an existing row before Create treats it as the same product
// rather than inserting a new one. Deliberately much stricter than
// brandHardThreshold (matcher.go's threshold for MATCHING a query to an
// existing food) — Insert's ON CONFLICT (brand, name) only catches EXACT
// name matches, but the LLM estimator's name field is free text and its
// phrasing isn't stable across calls (e.g. "Diet Coke (Coca-Cola Diet)" vs
// "Diet Coca-Cola" for the same product), so exact-match dedup silently let
// duplicate rows pile up. 0.75 is high enough that genuinely different
// products from the same brand (e.g. "Quest Protein Bar" vs "Quest Protein
// Shake") won't collide.
const createDuplicateThreshold = 0.75

// Create persists a user-confirmed food — the shared endpoint for both the
// LLM-estimate flow and the external-database-match flow. Nothing from
// outside this service (an external API, an LLM guess) reaches the foods
// table without a human confirming it first, since both sources have shown
// themselves to be unreliable (see CLAUDE.md's Food Lookup Flow and the
// "chicken wings" incident — USDA's top-ranked result for a plain search
// can be an outlier branded product's numbers).
//
// For branded foods, this first checks for an existing near-identical row
// (see createDuplicateThreshold) and reuses it instead of inserting, since
// Insert's exact-name ON CONFLICT can't catch near-duplicates from
// non-deterministic LLM naming.
func (s *Service) Create(ctx context.Context, f nutrition.Food) (nutrition.Food, error) {
	if f.Brand != nil && *f.Brand != "" {
		candidates, err := s.repo.SearchBranded(ctx, noUser, *f.Brand, f.Name)
		if err != nil {
			return nutrition.Food{}, err
		}
		if len(candidates) > 0 && candidates[0].Similarity >= createDuplicateThreshold {
			return candidates[0].Food, nil
		}
	}
	return s.repo.InsertShared(ctx, f)
}

func (s *Service) SearchWithScore(ctx context.Context, query string) ([]ScoredFood, error) {
	normalized := strings.TrimSpace(query)
	return s.repo.SearchWithScore(ctx, noUser, normalized)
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

		food := nutrition.Food{
			Name:     result.Name,
			Calories: result.Calories,
			Protein:  result.Protein,
			Carbs:    result.Carbs,
			Fat:      result.Fat,
			Fiber:    result.Fiber,
			Sodium:   result.Sodium,
		}
		if brand != "" {
			food.Brand = &brand
		}
		switch {
		case result.Unit != "":
			food.Unit = result.Unit
			food.UnitQuantity = result.UnitQuantity
		case result.GramsPerServing != nil:
			food.Unit = "count"
			food.UnitQuantity = 1
		default:
			food.Unit = "grams"
			food.UnitQuantity = 100
		}
		// PieceSize is independent of which basis (Unit/UnitQuantity) the
		// values above are expressed on — a food can be reported per-100g
		// AND still have a known per-piece weight (e.g. one slice of bread
		// ≈ 40g even though macros are given per 100g). The switch above
		// only picks Unit/UnitQuantity; this must always run when the
		// provider supplied a per-piece weight, or it's silently dropped
		// whenever result.Unit is set (which it always is from the AI
		// estimator — see EstimateNutrition's grams_per_unit field).
		if result.GramsPerServing != nil {
			food.PieceSize = result.GramsPerServing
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
func (s *Service) Resolve(ctx context.Context, query string) ([]ScoredFood, error) {
	return s.SearchWithScore(ctx, query)
}

// ResolveBranded is the read-only two-stage lookup for a query that
// specifies a brand: candidate generation via combined brand+name trigram
// similarity, with each candidate's brand-only similarity carried alongside
// so the caller (Matcher) can apply the hard brand filter / ambiguous-zone
// LLM-verification logic — see repository.SearchBranded's doc comment for
// why that decision doesn't belong here.
func (s *Service) ResolveBranded(ctx context.Context, brand, productName string) ([]ScoredFood, error) {
	return s.repo.SearchBranded(ctx, noUser, strings.TrimSpace(brand), strings.TrimSpace(productName))
}
