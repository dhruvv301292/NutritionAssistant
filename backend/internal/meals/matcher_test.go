package meals

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// fakeSearcher lets tests control exactly what candidates (and external
// fallback results) come back for a given query, without touching Postgres
// or a real external API.
type fakeSearcher struct {
	byQuery         map[string][]foods.ScoredFood
	brandedByBrand  map[string][]foods.ScoredFood
	externalByQuery map[string]*nutrition.Food
	err             error
	mu              sync.Mutex
	seenUserIDs     []int
	queries         []string
	cooked          map[int]nutrition.Food // by raw food id
	cookedErr       error
	cookedCalls     int
}

func (f *fakeSearcher) CookedVersion(_ context.Context, _ int, raw nutrition.Food) (nutrition.Food, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.cookedCalls++
	if f.cookedErr != nil {
		return nutrition.Food{}, f.cookedErr
	}
	return f.cooked[raw.ID], nil
}

func (f *fakeSearcher) record(userID int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.seenUserIDs = append(f.seenUserIDs, userID)
}

func (f *fakeSearcher) Resolve(_ context.Context, userID int, query string, excludeRecipes bool) ([]foods.ScoredFood, error) {
	f.record(userID)
	f.mu.Lock()
	f.queries = append(f.queries, query)
	f.mu.Unlock()
	if f.err != nil {
		return nil, f.err
	}
	return withoutRecipes(f.byQuery[query], excludeRecipes), nil
}

func (f *fakeSearcher) ResolveBranded(_ context.Context, userID int, brand, _ string, excludeRecipes bool) ([]foods.ScoredFood, error) {
	f.record(userID)
	if f.err != nil {
		return nil, f.err
	}
	return withoutRecipes(f.brandedByBrand[brand], excludeRecipes), nil
}

// withoutRecipes mirrors the repository's excludeRecipes filter.
func withoutRecipes(in []foods.ScoredFood, exclude bool) []foods.ScoredFood {
	if !exclude {
		return in
	}
	var out []foods.ScoredFood
	for _, c := range in {
		if !c.Food.IsRecipe {
			out = append(out, c)
		}
	}
	return out
}

func (f *fakeSearcher) FetchExternal(_ context.Context, query, _ string) *nutrition.Food {
	return f.externalByQuery[query]
}

// fakeVerifier lets tests control the LLM brand-verification verdict
// without hitting a real model.
type fakeVerifier struct {
	verdict bool
	err     error
}

func (f *fakeVerifier) VerifyBrandMatch(_ context.Context, _, _, _, _ string) (bool, error) {
	return f.verdict, f.err
}

func per100Solid(id int, name string, kcal float64) nutrition.Food {
	return nutrition.Food{ID: id, Name: name, Form: nutrition.FormSolid, Unit: nutrition.UnitG, UnitQuantity: 100, Calories: kcal}
}

func chickenThigh() nutrition.Food  { return per100Solid(1, "Chicken Thigh, Raw", 130) }
func chickenBreast() nutrition.Food { return per100Solid(2, "Chicken Breast, Raw", 120) }

func egg() nutrition.Food {
	e := per100Solid(3, "Egg", 143)
	piece := 50.0
	e.PieceSize = &piece
	return e
}

func TestIsAmbiguous_SingleCandidateNeverAmbiguous(t *testing.T) {
	if isAmbiguous([]foods.ScoredFood{{Food: chickenThigh(), Similarity: 0.9}}) {
		t.Error("expected single candidate to not be ambiguous")
	}
}

func TestIsAmbiguous_ClearLeaderNotAmbiguous(t *testing.T) {
	candidates := []foods.ScoredFood{
		{Food: chickenThigh(), Similarity: 0.9},
		{Food: chickenBreast(), Similarity: 0.3},
	}
	if isAmbiguous(candidates) {
		t.Error("expected a clear score gap to not be ambiguous")
	}
}

func TestIsAmbiguous_CloseScoresAreAmbiguous(t *testing.T) {
	candidates := []foods.ScoredFood{
		{Food: chickenThigh(), Similarity: 0.42},
		{Food: chickenBreast(), Similarity: 0.40},
	}
	if !isAmbiguous(candidates) {
		t.Error("expected a close score gap to be ambiguous")
	}
}

func TestMatcher_ResolveItems_PreservesInputOrder(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"egg":     {{Food: egg(), Similarity: 0.9}},
		"chicken": {{Food: chickenThigh(), Similarity: 0.9}},
		"rice":    {}, // no match on purpose
	}}
	matcher := &Matcher{foodService: fake}

	items := []ItemRequest{
		{FoodName: "chicken", Quantity: 230, Unit: "g"},
		{FoodName: "rice", Quantity: 150, Unit: "g"},
		{FoodName: "egg", Quantity: 2, Unit: "count"},
	}

	results := matcher.ResolveItems(context.Background(), 1, items)

	if len(results) != 3 {
		t.Fatalf("expected 3 results, got %d", len(results))
	}
	if results[0].FoodName != "chicken" || results[0].MatchedFood == nil {
		t.Errorf("result[0]: expected matched chicken, got %+v", results[0])
	}
	if results[1].FoodName != "rice" || results[1].Error == "" {
		t.Errorf("result[1]: expected unresolved rice, got %+v", results[1])
	}
	if results[2].FoodName != "egg" || results[2].MatchedFood == nil {
		t.Errorf("result[2]: expected matched egg, got %+v", results[2])
	}
}

func TestMatcher_ResolveItems_AmbiguousItemReportsCandidates(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"chicken": {
			{Food: chickenThigh(), Similarity: 0.42},
			{Food: chickenBreast(), Similarity: 0.40},
		},
	}}
	matcher := &Matcher{foodService: fake}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{
		{FoodName: "chicken", Quantity: 100, Unit: "g"},
	})

	if !results[0].Ambiguous {
		t.Fatal("expected item to be reported ambiguous")
	}
	if len(results[0].Candidates) != 2 {
		t.Errorf("expected 2 candidates, got %d", len(results[0].Candidates))
	}
	if results[0].MatchedFood != nil {
		t.Error("expected no matched food when ambiguous")
	}
}

func TestMatcher_ResolveItems_LookupErrorSurfacedPerItem(t *testing.T) {
	fake := &fakeSearcher{err: errors.New("connection refused")}
	matcher := &Matcher{foodService: fake}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{
		{FoodName: "chicken", Quantity: 100, Unit: "g"},
	})

	if results[0].Error == "" {
		t.Error("expected lookup error to be surfaced on the item")
	}
}

func TestMatcher_ResolveItems_ExternalMatchIsDraftNotAutoTrusted(t *testing.T) {
	externalFood := &nutrition.Food{Name: "CHICKEN WINGS", Form: nutrition.FormSolid, Unit: "g", UnitQuantity: 100, Calories: 283}
	fake := &fakeSearcher{
		byQuery:         map[string][]foods.ScoredFood{}, // nothing in "our" DB
		externalByQuery: map[string]*nutrition.Food{"chicken wings": externalFood},
	}
	matcher := &Matcher{foodService: fake}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{
		{FoodName: "chicken wings", Quantity: 100, Unit: "g"},
	})

	if results[0].Draft == nil {
		t.Fatal("expected a draft food from the external provider")
	}
	if results[0].Draft.Name != "CHICKEN WINGS" {
		t.Errorf("unexpected draft: %+v", results[0].Draft)
	}
	// An external hit is never a saved match: it stays a draft (saved only
	// when the meal is logged or the user edits it), though its nutrition
	// is shown so the user can check it.
	if results[0].MatchedFood != nil {
		t.Error("external match should not be treated as a confirmed MatchedFood")
	}
	if results[0].Nutrition == nil || results[0].Nutrition.Calories != 283 {
		t.Errorf("draft nutrition = %+v, want 283 kcal for 100 g", results[0].Nutrition)
	}
	if results[0].Error != "" {
		t.Errorf("expected no error for an external match awaiting confirmation, got %q", results[0].Error)
	}
}

func questShake() nutrition.Food {
	brand := "Quest"
	f := nutrition.Food{ID: 5, Name: "Protein Shake", Brand: &brand, Form: nutrition.FormLiquid, Unit: "ml", UnitQuantity: 100, Calories: 50}
	piece := 325.0
	f.PieceSize = &piece
	return f
}

func optimumShake() nutrition.Food {
	brand := "Optimum Nutrition"
	f := nutrition.Food{ID: 6, Name: "Protein Shake", Brand: &brand, Form: nutrition.FormLiquid, Unit: "ml", UnitQuantity: 100, Calories: 45}
	piece := 325.0
	f.PieceSize = &piece
	return f
}

func brandedItem(brand string) ItemRequest {
	return ItemRequest{FoodName: "protein shake", Brand: &brand, Quantity: 1, Unit: "count"}
}

func TestMatcher_ResolveItems_BrandHardThresholdAccepted(t *testing.T) {
	fake := &fakeSearcher{brandedByBrand: map[string][]foods.ScoredFood{
		"Quest": {{Food: questShake(), Similarity: 0.9, BrandSimilarity: 1.0, NameSimilarity: 0.6}},
	}}
	matcher := &Matcher{foodService: fake, verifier: &fakeVerifier{}}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{brandedItem("Quest")})

	if results[0].MatchedFood == nil {
		t.Fatal("expected a confirmed match for a brand clearing the hard threshold")
	}
	if results[0].MatchedFood.Name != "Protein Shake" || results[0].MatchedFood.Brand == nil || *results[0].MatchedFood.Brand != "Quest" {
		t.Errorf("matched wrong food: %+v", results[0].MatchedFood)
	}
}

// This is the exact bug the two-stage design fixes: a wrong-brand,
// right-category candidate (Quest, when the user asked for Optimum
// Nutrition) must never be silently accepted just because the product name
// ("protein shake") matches well overall.
func TestMatcher_ResolveItems_WrongBrandRejectedEvenWithGoodNameMatch(t *testing.T) {
	fake := &fakeSearcher{
		brandedByBrand: map[string][]foods.ScoredFood{
			// "Optimum Nutrition" vs "Quest" brand similarity is low —
			// below brandAmbiguousLow, so no LLM call should even happen.
			"Optimum Nutrition": {{Food: questShake(), Similarity: 0.7, BrandSimilarity: 0.1, NameSimilarity: 0.6}},
		},
		externalByQuery: map[string]*nutrition.Food{
			"Optimum Nutrition protein shake": {Name: "Optimum Nutrition Gold Standard", Form: nutrition.FormLiquid, Unit: "ml", UnitQuantity: 100, Calories: 40},
		},
	}
	verifier := &fakeVerifier{verdict: true} // would wrongly say yes if called
	matcher := &Matcher{foodService: fake, verifier: verifier}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{brandedItem("Optimum Nutrition")})

	if results[0].MatchedFood != nil {
		t.Fatalf("expected the wrong-brand candidate to be rejected, got matched food %+v", results[0].MatchedFood)
	}
	if results[0].Draft == nil {
		t.Fatal("expected fallthrough to external lookup with brand preserved")
	}
}

func TestMatcher_ResolveItems_AmbiguousBrandUsesLLMVerifier(t *testing.T) {
	fake := &fakeSearcher{brandedByBrand: map[string][]foods.ScoredFood{
		// In the ambiguous middle zone (0.4-0.6) — e.g. an abbreviation.
		"Opti Nutrition": {{Food: optimumShake(), Similarity: 0.75, BrandSimilarity: 0.5, NameSimilarity: 0.6}},
	}}
	matcher := &Matcher{foodService: fake, verifier: &fakeVerifier{verdict: true}}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{brandedItem("Opti Nutrition")})

	if results[0].MatchedFood == nil {
		t.Fatal("expected the LLM verifier's yes verdict to confirm the match")
	}
}

func TestMatcher_ResolveItems_AmbiguousBrandRejectedOnLLMNo(t *testing.T) {
	fake := &fakeSearcher{brandedByBrand: map[string][]foods.ScoredFood{
		"Opti Nutrition": {{Food: optimumShake(), Similarity: 0.75, BrandSimilarity: 0.5, NameSimilarity: 0.6}},
	}}
	matcher := &Matcher{foodService: fake, verifier: &fakeVerifier{verdict: false}}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{brandedItem("Opti Nutrition")})

	if results[0].MatchedFood != nil {
		t.Fatal("expected the LLM verifier's no verdict to reject the match")
	}
}

func TestMatcher_ResolveItems_NoMatchAnywhereReportsError(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{}}
	matcher := &Matcher{foodService: fake}

	results := matcher.ResolveItems(context.Background(), 1, []ItemRequest{
		{FoodName: "nonexistent food", Quantity: 100, Unit: "g"},
	})

	if results[0].Error == "" {
		t.Error("expected an error when nothing matches locally or externally")
	}
	if results[0].Draft != nil {
		t.Error("expected no draft when no external provider had a match")
	}
	if results[0].ErrorKind != "not_found" {
		t.Errorf("error kind = %q, want not_found", results[0].ErrorKind)
	}
}

func TestMatcher_PassesUserIDToSearch(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{"chicken": {{Food: chickenThigh(), Similarity: 0.9}}}}
	matcher := &Matcher{foodService: fake}

	matcher.ResolveItems(context.Background(), 7, []ItemRequest{{FoodName: "chicken", Quantity: 100, Unit: "g"}})

	if len(fake.seenUserIDs) != 1 || fake.seenUserIDs[0] != 7 {
		t.Errorf("search saw user IDs %v, want [7]", fake.seenUserIDs)
	}
}

func TestMatcher_ConvertsCountToGrams(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{"egg": {{Food: egg(), Similarity: 0.9}}}}
	matcher := &Matcher{foodService: fake}

	r := matcher.ResolveItems(context.Background(), 1, []ItemRequest{{FoodName: "egg", Quantity: 2, Unit: "count"}})[0]

	if r.Quantity != 100 || r.Unit != "g" {
		t.Errorf("got %v %s, want 100 g", r.Quantity, r.Unit)
	}
	if r.ParsedQuantity != 2 || r.ParsedUnit != "count" {
		t.Errorf("parsed %v %s, want 2 count", r.ParsedQuantity, r.ParsedUnit)
	}
	if r.Nutrition == nil || r.Nutrition.Calories != 143 {
		t.Errorf("nutrition %+v, want 143 kcal", r.Nutrition)
	}
}

func TestMatcher_ConversionErrorIsPerItem(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"chicken": {{Food: chickenThigh(), Similarity: 0.9}},
		"egg":     {{Food: egg(), Similarity: 0.9}},
	}}
	matcher := &Matcher{foodService: fake}

	rs := matcher.ResolveItems(context.Background(), 1, []ItemRequest{
		{FoodName: "chicken", Quantity: 250, Unit: "ml"},
		{FoodName: "egg", Quantity: 1, Unit: "count"},
	})

	if rs[0].ErrorKind != "unit_conversion" || rs[0].MatchedFood == nil || rs[0].Nutrition != nil {
		t.Errorf("item 0 = %+v, want matched food with unit_conversion error and no nutrition", rs[0])
	}
	if rs[1].Error != "" || rs[1].Quantity != 50 {
		t.Errorf("item 1 = %+v, want resolved 50 g", rs[1])
	}
}

func TestMatcher_DraftGetsQuantityAndNutrition(t *testing.T) {
	draft := &nutrition.Food{Name: "Whey Protein", Form: nutrition.FormSolid, Unit: "g", UnitQuantity: 100, Calories: 400, Source: "llm"}
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{}, externalByQuery: map[string]*nutrition.Food{"whey protein": draft}}
	matcher := &Matcher{foodService: fake}

	r := matcher.ResolveItems(context.Background(), 1, []ItemRequest{{FoodName: "whey protein", Quantity: 30, Unit: "g"}})[0]

	if r.Draft == nil || r.Quantity != 30 || r.Unit != "g" || r.Nutrition == nil || r.Nutrition.Calories != 120 {
		t.Errorf("got %+v, want draft at 30 g with 120 kcal", r)
	}
}

func TestMatcher_AmbiguousCandidatesCarryConvertedQuantity(t *testing.T) {
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"chicken": {{Food: chickenThigh(), Similarity: 0.42}, {Food: chickenBreast(), Similarity: 0.40}},
	}}
	matcher := &Matcher{foodService: fake}

	r := matcher.ResolveItems(context.Background(), 1, []ItemRequest{{FoodName: "chicken", Quantity: 4, Unit: "oz"}})[0]

	if !r.Ambiguous || len(r.Candidates) != 2 {
		t.Fatalf("want 2 ambiguous candidates, got %+v", r)
	}
	for _, c := range r.Candidates {
		if c.Unit != "g" || c.Quantity != 4*28.3495 || c.Nutrition == nil {
			t.Errorf("candidate %s: %v %s nutrition %+v, want 113.398 g with nutrition", c.Food.Name, c.Quantity, c.Unit, c.Nutrition)
		}
	}
}

func TestMatcher_OwnFoodBeatsSameNameShared(t *testing.T) {
	owner := 1
	own := per100Solid(20, "Oat Milk", 45)
	own.OwnerUserID = &owner
	shared := per100Solid(21, "Oat Milk", 60)
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"oat milk": {{Food: own, Similarity: 1.0}, {Food: shared, Similarity: 1.0}},
	}}
	matcher := &Matcher{foodService: fake}

	r := matcher.ResolveItems(context.Background(), 1, []ItemRequest{{FoodName: "oat milk", Quantity: 100, Unit: "g"}})[0]

	if r.Ambiguous || r.MatchedFood == nil || r.MatchedFood.ID != 20 {
		t.Errorf("got ambiguous=%v matched=%+v, want the user's own food 20", r.Ambiguous, r.MatchedFood)
	}
}

func TestMatcher_OwnFoodFarBehindDoesNotWin(t *testing.T) {
	owner := 1
	own := per100Solid(20, "Oat Cookies", 450)
	own.OwnerUserID = &owner
	fake := &fakeSearcher{byQuery: map[string][]foods.ScoredFood{
		"oat milk": {{Food: per100Solid(21, "Oat Milk", 60), Similarity: 1.0}, {Food: own, Similarity: 0.45}},
	}}
	matcher := &Matcher{foodService: fake}

	r := matcher.ResolveItems(context.Background(), 1, []ItemRequest{{FoodName: "oat milk", Quantity: 100, Unit: "g"}})[0]

	if r.MatchedFood == nil || r.MatchedFood.ID != 21 {
		t.Errorf("matched %+v, want shared 21 (own food is a much worse match)", r.MatchedFood)
	}
}

func TestConvert_VolumeOfASolidUsesTheGramEstimate(t *testing.T) {
	pb := nutrition.Food{Form: nutrition.FormSolid, Unit: nutrition.UnitG, UnitQuantity: 100, Calories: 588}
	g := 32.0
	q, n, err := convert(pb, ItemRequest{Quantity: 2, Unit: "tbsp", EstimatedGrams: &g})
	if err != nil || q != 32 || n.Calories < 188 || n.Calories > 189 {
		t.Fatalf("got q=%v kcal=%v err=%v, want 32 g", q, n.Calories, err)
	}
	// No estimate: still a unit mismatch (the card asks for the amount).
	if _, _, err := convert(pb, ItemRequest{Quantity: 2, Unit: "tbsp"}); !errors.Is(err, nutrition.ErrUnitMismatch) {
		t.Fatalf("err = %v, want ErrUnitMismatch", err)
	}
	// A drink uses the volume itself, not the estimate.
	milk := nutrition.Food{Form: nutrition.FormLiquid, Unit: nutrition.UnitML, UnitQuantity: 100}
	if q, _, _ := convert(milk, ItemRequest{Quantity: 2, Unit: "tbsp", EstimatedGrams: &g}); q < 29.57 || q > 29.58 {
		t.Fatalf("milk: got %v ml, want 29.57", q)
	}
}

// "20 oz matcha latte from Tous Les Jours" with only the ube latte and a
// croquette from that brand on file: the brand matches but the product
// doesn't, so it must not offer those as choices — it estimates a new food.
func TestMatcher_ResolveItems_SameBrandDifferentProductFallsBack(t *testing.T) {
	ube := per100Solid(20, "Iced Ube Latte (16 oz)", 50)
	croquette := per100Solid(21, "Curry Croquette", 250)
	brand := "Tous Les Jours"
	ube.Brand, croquette.Brand = &brand, &brand
	fake := &fakeSearcher{
		brandedByBrand: map[string][]foods.ScoredFood{brand: {
			{Food: ube, Similarity: 0.6, BrandSimilarity: 1, NameSimilarity: 0.21},
			{Food: croquette, Similarity: 0.5, BrandSimilarity: 1, NameSimilarity: 0.08},
		}},
		externalByQuery: map[string]*nutrition.Food{
			"Tous Les Jours matcha latte": {Name: "Matcha Latte", Form: nutrition.FormLiquid, Unit: "ml", UnitQuantity: 100, Calories: 60},
		},
	}
	matcher := &Matcher{foodService: fake, verifier: &fakeVerifier{}}
	item := ItemRequest{FoodName: "matcha latte", Brand: &brand, Quantity: 20, Unit: "oz"}

	got := matcher.ResolveItems(context.Background(), 1, []ItemRequest{item})[0]

	if got.Ambiguous || got.MatchedFood != nil {
		t.Fatalf("offered/matched another product of the brand: ambiguous=%v matched=%+v", got.Ambiguous, got.MatchedFood)
	}
	if got.Draft == nil {
		t.Fatal("expected a new estimated food for the matcha latte")
	}
}

func TestResolveIngredients_ExcludesRecipeFoods(t *testing.T) {
	owner := 1
	recipe := per100Solid(40, "Chicken rice bowl", 150)
	recipe.OwnerUserID, recipe.IsRecipe = &owner, true
	shared := per100Solid(41, "Chicken rice bowl", 180)
	brand := "Kirkland"
	brandedRecipe := recipe
	brandedRecipe.Brand = &brand
	fake := &fakeSearcher{
		byQuery: map[string][]foods.ScoredFood{
			"chicken rice bowl": {{Food: recipe, Similarity: 1}, {Food: shared, Similarity: 1}},
		},
		brandedByBrand: map[string][]foods.ScoredFood{
			brand: {{Food: brandedRecipe, Similarity: 1, BrandSimilarity: 1, NameSimilarity: 1}},
		},
		externalByQuery: map[string]*nutrition.Food{"Kirkland chicken rice bowl": {Name: "Chicken rice bowl", Brand: &brand, Form: nutrition.FormSolid, Unit: nutrition.UnitG, UnitQuantity: 100}},
	}
	m := &Matcher{foodService: fake}
	items := []ItemRequest{
		{FoodName: "chicken rice bowl", Quantity: 300, Unit: "g"},
		{FoodName: "chicken rice bowl", Quantity: 300, Unit: "g", Brand: &brand},
	}

	got := m.ResolveIngredients(context.Background(), 1, items)
	if got[0].MatchedFood == nil || got[0].MatchedFood.ID != 41 {
		t.Errorf("unbranded: matched %+v, want shared food 41 (recipe excluded)", got[0].MatchedFood)
	}
	if got[1].MatchedFood != nil || got[1].Draft == nil {
		t.Errorf("branded: matched %+v draft %+v, want a draft (recipe excluded)", got[1].MatchedFood, got[1].Draft)
	}

	meal := m.ResolveItems(context.Background(), 1, items[:1])
	if meal[0].MatchedFood == nil || meal[0].MatchedFood.ID != 40 {
		t.Errorf("meal logging: matched %+v, want the recipe food 40", meal[0].MatchedFood)
	}
}
