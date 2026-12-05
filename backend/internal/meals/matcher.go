package meals

import (
	"context"
	"errors"
	"log"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"golang.org/x/sync/errgroup"
)

// ambiguityGap is the minimum similarity-score lead the top candidate needs
// over the runner-up before we're willing to auto-pick it. Below this, we
// report the item as ambiguous instead of guessing.
const ambiguityGap = 0.05

// brandHardThreshold/brandAmbiguousLow mirror foods/repository.go's
// constants of the same meaning — duplicated here rather than imported
// because they govern a decision (accept/reject/verify) that belongs to the
// matcher, not the repository. Keep these in sync with repository.go if
// tuning.
const brandHardThreshold = 0.6
const brandAmbiguousLow = 0.4

// productNameMin: a same-brand food must also be this similar by product
// name alone, or it's a different product of that brand ("matcha latte" vs
// "Iced Ube Latte (16 oz)" scores 0.21; real matches score 0.3+).
const productNameMin = 0.3

// searcher is the subset of foods.Service the matcher depends on. Defined
// here (not in foods) so tests can supply a fake without touching the DB.
type searcher interface {
	Resolve(ctx context.Context, userID int, query string, excludeRecipes bool) ([]foods.ScoredFood, error)
	ResolveBranded(ctx context.Context, userID int, brand, productName string, excludeRecipes bool) ([]foods.ScoredFood, error)
	FetchExternal(ctx context.Context, query, brand string) *nutrition.Food
	CookedVersion(ctx context.Context, userID int, raw nutrition.Food) (nutrition.Food, error)
}

// brandVerifier is the subset of ai.Client the matcher depends on for
// resolving ambiguous brand matches. Defined here so tests can fake it.
type brandVerifier interface {
	VerifyBrandMatch(ctx context.Context, queryBrand, queryProduct, candidateBrand, candidateName string) (bool, error)
}

type Matcher struct {
	foodService searcher
	verifier    brandVerifier
}

func NewMatcher(foodService *foods.Service, verifier brandVerifier) *Matcher {
	return &Matcher{foodService: foodService, verifier: verifier}
}

// ResolveItems matches every requested item against the food catalog
// concurrently — one goroutine per item — and returns results in the same
// order as the input, regardless of which goroutine finishes first.
func (m *Matcher) ResolveItems(ctx context.Context, userID int, items []ItemRequest) []ItemResult {
	return m.resolveAll(ctx, userID, items, false)
}

// ResolveIngredients is ResolveItems for recipe ingredients: recipe foods
// are never candidates, since a recipe cannot contain a recipe.
func (m *Matcher) ResolveIngredients(ctx context.Context, userID int, items []ItemRequest) []ItemResult {
	return m.resolveAll(ctx, userID, items, true)
}

func (m *Matcher) resolveAll(ctx context.Context, userID int, items []ItemRequest, excludeRecipes bool) []ItemResult {
	results := make([]ItemResult, len(items))

	g, ctx := errgroup.WithContext(ctx)
	for i, item := range items {
		i, item := i, item // capture loop variables per-goroutine
		g.Go(func() error {
			results[i] = m.resolve(ctx, userID, item, excludeRecipes)
			return nil
		})
	}
	// Errors are captured per-item in ItemResult.Error rather than failing
	// the whole batch, so g.Wait()'s error is always nil here.
	_ = g.Wait()

	return results
}

// isAmbiguous reports whether the top-scored candidate isn't clearly ahead
// of the runner-up. A single candidate is never ambiguous.
func isAmbiguous(candidates []foods.ScoredFood) bool {
	return len(candidates) > 1 && candidates[0].Similarity-candidates[1].Similarity < ambiguityGap
}

// preferOwn applies the spec's lookup order (the user's own foods first):
// when any of the user's foods scores within ambiguityGap of the best
// candidate, only the user's foods are kept. A user-only food doesn't hide
// a same-name shared food in SQL (only copies do), so without this the two
// would tie and show as two identical "pick one" choices.
func preferOwn(candidates []foods.ScoredFood, userID int) []foods.ScoredFood {
	if len(candidates) == 0 {
		return candidates
	}
	top := candidates[0].Similarity
	var own []foods.ScoredFood
	for _, c := range candidates {
		if c.Food.OwnerUserID != nil && *c.Food.OwnerUserID == userID && top-c.Similarity < ambiguityGap {
			own = append(own, c)
		}
	}
	if len(own) == 0 {
		return candidates
	}
	return own
}

// searchQuery builds the food name used for the brand-agnostic path (no
// brand on the item) and for external/LLM lookups. Preparation is folded in
// since raw vs. cooked nutrition profiles differ meaningfully; see the
// brandedQuery doc comment for why brand is handled separately rather than
// folded into this same string.
func searchQuery(item ItemRequest) string {
	query := item.FoodName
	if item.Preparation != nil && *item.Preparation != "" {
		query = *item.Preparation + " " + query
	}
	return query
}

func brandOf(item ItemRequest) string {
	if item.Brand == nil {
		return ""
	}
	return *item.Brand
}

func (m *Matcher) resolveItem(ctx context.Context, userID int, item ItemRequest) ItemResult {
	return m.resolve(ctx, userID, item, false)
}

func (m *Matcher) resolve(ctx context.Context, userID int, item ItemRequest, excludeRecipes bool) ItemResult {
	result := ItemResult{
		FoodName:       item.FoodName,
		Brand:          item.Brand,
		ParsedQuantity: item.Quantity,
		ParsedUnit:     item.Unit,
	}

	brand := brandOf(item)
	if brand != "" {
		return m.resolveBrandedItem(ctx, userID, item, brand, result, excludeRecipes)
	}

	if cooked, ok := m.cookedVersion(ctx, userID, item, excludeRecipes); ok {
		// A cooked version has no piece or serving size, so "2 boiled eggs"
		// can't be weighed on it: keep the usual cooked lookup for those.
		if _, _, err := convert(cooked, item); err == nil {
			return finalizeMatch(result, cooked, item)
		}
	}

	query := searchQuery(item)

	candidates, err := m.foodService.Resolve(ctx, userID, query, excludeRecipes)
	if err != nil {
		result.Error = "lookup failed: " + err.Error()
		result.ErrorKind = ErrorKindLookupFailed
		return result
	}

	if len(candidates) == 0 {
		return m.fallbackToDraft(ctx, result, item, query, "")
	}
	candidates = preferOwn(candidates, userID)

	if isAmbiguous(candidates) {
		return ambiguous(result, candidates, item)
	}

	return finalizeMatch(result, candidates[0].Food, item)
}

// cookedVersion handles "cooked X" when X is the user's own raw food: the
// item is weighed cooked, so it uses the user's cooked version of X (raw
// values / cooked yield). ok is false in every other case (not a cooked
// preparation, no single own raw food, a recipe food, no known yield), and
// the caller carries on with the usual cooked lookup.
func (m *Matcher) cookedVersion(ctx context.Context, userID int, item ItemRequest, excludeRecipes bool) (nutrition.Food, bool) {
	if item.Preparation == nil || !nutrition.IsCookedWord(*item.Preparation) {
		return nutrition.Food{}, false
	}
	candidates, err := m.foodService.Resolve(ctx, userID, item.FoodName, excludeRecipes)
	if err != nil || len(candidates) == 0 {
		return nutrition.Food{}, false
	}
	candidates = preferOwn(candidates, userID)
	if isAmbiguous(candidates) {
		return nutrition.Food{}, false
	}
	raw := candidates[0].Food
	if raw.OwnerUserID == nil || *raw.OwnerUserID != userID || raw.CookedFromFoodID != nil || raw.IsRecipe ||
		nutrition.IsCookedWord(raw.Name) {
		return nutrition.Food{}, false
	}
	cooked, err := m.foodService.CookedVersion(ctx, userID, raw)
	if err != nil {
		if !errors.Is(err, foods.ErrNoYield) {
			log.Printf("cooked version of food %d: %v", raw.ID, err)
		}
		return nutrition.Food{}, false
	}
	return cooked, true
}

// fallbackToDraft asks the external providers (the AI estimator today) for
// an unsaved draft, converted like a matched food.
func (m *Matcher) fallbackToDraft(ctx context.Context, result ItemResult, item ItemRequest, query, brand string) ItemResult {
	draft := m.foodService.FetchExternal(ctx, query, brand)
	if draft == nil {
		result.Error = "no matching food found"
		result.ErrorKind = ErrorKindNotFound
		return result
	}
	result.Draft = draft
	return applyQuantity(result, *draft, item)
}

func ambiguous(result ItemResult, candidates []foods.ScoredFood, item ItemRequest) ItemResult {
	result.Ambiguous = true
	for _, c := range candidates {
		cand := Candidate{Food: c.Food}
		q, n, err := convert(c.Food, item)
		if err != nil {
			cand.Error = err.Error()
		} else {
			cand.Quantity, cand.Unit, cand.Nutrition = q, c.Food.Unit, &n
		}
		result.Candidates = append(result.Candidates, cand)
	}
	return result
}

// convert turns the item's parsed quantity into the food's basis and
// computes its nutrition.
func convert(food nutrition.Food, item ItemRequest) (float64, nutrition.Nutrition, error) {
	q, err := nutrition.ToBasis(item.Quantity, item.Unit, food)
	if errors.Is(err, nutrition.ErrUnitMismatch) && food.Unit == nutrition.UnitG &&
		item.EstimatedGrams != nil && *item.EstimatedGrams > 0 {
		// A volume of something stored by weight: use the AI's gram estimate.
		q, err = *item.EstimatedGrams, nil
	}
	if err != nil {
		return 0, nutrition.Nutrition{}, err
	}
	n, err := nutrition.CalculateNutrition(food, q, food.Unit)
	return q, n, err
}

// applyQuantity fills Quantity/Unit/Nutrition for the chosen food, or marks
// a per-item unit_conversion error (the food stays attached so the user can
// set the amount by hand).
func applyQuantity(result ItemResult, food nutrition.Food, item ItemRequest) ItemResult {
	result.Unit = food.Unit
	q, n, err := convert(food, item)
	if err != nil {
		result.Error = err.Error()
		result.ErrorKind = ErrorKindUnitConversion
		return result
	}
	result.Quantity = q
	result.Nutrition = &n
	return result
}

// resolveBrandedItem implements the two-stage retrieval + verification flow
// for a query that specifies a brand:
//
//  1. Candidate generation: trigram similarity over "brand name" combined,
//     forgiving of typos, returns up to 10 ranked candidates.
//  2. Verification: brand similarity is checked as a hard filter, SEPARATE
//     from the combined score. "Protein shake" matching across brands is
//     expected and fine; a different brand passing this filter is not — see
//     the "David protein bar" / "Quest protein shake" false-match this
//     replaced (searchQuery previously folded brand into one fuzzy string,
//     so a wrong-brand-right-category food could still slip through at the
//     bare similarityThreshold).
//     - brand_sim >= brandHardThreshold: accept.
//     - brand_sim < brandAmbiguousLow: reject outright, no LLM call.
//     - otherwise (the ambiguous middle): ask the LLM verifier, since this
//     is exactly the misspelling/abbreviation zone trigram similarity
//     can't resolve on its own.
//
// Falls through to FetchExternal (with brand preserved) when nothing in our
// own database survives verification, same unconfirmed-draft-then-human-
// review contract as the unbranded path.
func (m *Matcher) resolveBrandedItem(ctx context.Context, userID int, item ItemRequest, brand string, result ItemResult, excludeRecipes bool) ItemResult {
	productName := searchQuery(item)

	candidates, err := m.foodService.ResolveBranded(ctx, userID, brand, productName, excludeRecipes)
	if err != nil {
		result.Error = "lookup failed: " + err.Error()
		result.ErrorKind = ErrorKindLookupFailed
		return result
	}

	var verified []foods.ScoredFood
	for _, c := range candidates {
		if strings.TrimSpace(item.FoodName) != "" && c.NameSimilarity < productNameMin {
			continue // same brand, different product
		}
		switch {
		case c.BrandSimilarity >= brandHardThreshold:
			verified = append(verified, c)
		case c.BrandSimilarity < brandAmbiguousLow:
			// Confidently a different brand — reject without spending an
			// LLM call on it.
		default:
			candidateBrand := ""
			if c.Food.Brand != nil {
				candidateBrand = *c.Food.Brand
			}
			same, err := m.verifier.VerifyBrandMatch(ctx, brand, productName, candidateBrand, c.Food.Name)
			if err == nil && same {
				verified = append(verified, c)
			}
			// A verifier error or a "no" verdict both fall through to
			// rejection — an unconfirmed API/LLM failure should never
			// silently promote a brand match we couldn't actually confirm.
		}
	}

	if len(verified) == 0 {
		return m.fallbackToDraft(ctx, result, item, brand+" "+productName, brand)
	}
	verified = preferOwn(verified, userID)

	if isAmbiguous(verified) {
		return ambiguous(result, verified, item)
	}

	return finalizeMatch(result, verified[0].Food, item)
}

func finalizeMatch(result ItemResult, food nutrition.Food, item ItemRequest) ItemResult {
	result.MatchedFood = &food
	return applyQuantity(result, food, item)
}
