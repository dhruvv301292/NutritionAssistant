package recipes

import (
	"context"
	"errors"
	"math"
	"strings"
	"sync"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/meals"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

type fakeParser struct {
	out    ai.ParsedRecipe
	labels []string
}

func (p *fakeParser) ParseRecipe(_ context.Context, _ string, labels []string) (ai.ParsedRecipe, error) {
	p.labels = labels
	return p.out, nil
}

// fakeMatcher returns the food named by each item, at the item's grams.
type fakeMatcher struct {
	byName map[string]nutrition.Food
	asked  []string
}

func (m *fakeMatcher) ResolveIngredients(_ context.Context, _ int, items []meals.ItemRequest) []meals.ItemResult {
	out := make([]meals.ItemResult, len(items))
	for i, it := range items {
		m.asked = append(m.asked, it.FoodName)
		r := meals.ItemResult{FoodName: it.FoodName, Brand: it.Brand, ParsedQuantity: it.Quantity, ParsedUnit: it.Unit}
		f, ok := m.byName[it.FoodName]
		if !ok {
			r.ErrorKind = meals.ErrorKindNotFound
		} else {
			n, _ := nutrition.CalculateNutrition(f, it.Quantity, f.Unit)
			r.MatchedFood, r.Quantity, r.Unit, r.Nutrition = &f, it.Quantity, f.Unit, &n
		}
		out[i] = r
	}
	return out
}

type fakeCooked struct{ byRaw map[int]nutrition.Food }

func (c fakeCooked) GetCookedVersion(_ context.Context, _, rawID int) (nutrition.Food, error) {
	if f, ok := c.byRaw[rawID]; ok {
		return f, nil
	}
	return nutrition.Food{}, foods.ErrNotFound
}

type fakeYields struct {
	mu    sync.Mutex
	calls int
}

func (y *fakeYields) EstimateCookedYield(context.Context, string) (float64, error) {
	y.mu.Lock()
	defer y.mu.Unlock()
	y.calls++
	return 2.5, nil
}

// fakeFoods records how each ingredient food was saved.
type fakeFoods struct {
	visible map[int]nutrition.Food
	calls   []string
	nextID  int
}

func (f *fakeFoods) GetVisible(_ context.Context, _, id int) (nutrition.Food, error) {
	if food, ok := f.visible[id]; ok {
		return food, nil
	}
	return nutrition.Food{}, foods.ErrNotFound
}
func (f *fakeFoods) saved(call string, d nutrition.Food, owner *int) nutrition.Food {
	f.calls = append(f.calls, call)
	f.nextID++
	d.ID, d.OwnerUserID = 500+f.nextID, owner
	if f.visible == nil {
		f.visible = map[int]nutrition.Food{}
	}
	f.visible[d.ID] = d
	return d
}
func (f *fakeFoods) CreateShared(_ context.Context, d nutrition.Food) (nutrition.Food, error) {
	return f.saved("CreateShared", d, nil), nil
}
func (f *fakeFoods) CreateSharedFromUser(_ context.Context, _ int, d nutrition.Food, userValues bool) (nutrition.Food, error) {
	if userValues {
		return f.saved("CreateSharedFromUser(user)", d, nil), nil
	}
	return f.saved("CreateSharedFromUser", d, nil), nil
}
func (f *fakeFoods) SaveLabelFood(_ context.Context, userID int, d nutrition.Food) (nutrition.Food, error) {
	return f.saved("Personal", d, &userID), nil
}

type fakeStore struct {
	created []IngredientRow
	title   string
	serving *float64
	cooked  *float64
}

func (s *fakeStore) Create(_ context.Context, _ int, title, _ string, serving, cooked *float64, rows []IngredientRow) (int, error) {
	s.title, s.serving, s.cooked, s.created = title, serving, cooked, rows
	return 1, nil
}
func (s *fakeStore) Update(_ context.Context, _, _ int, title, _ string, serving, cooked *float64, rows []IngredientRow) error {
	s.title, s.serving, s.cooked, s.created = title, serving, cooked, rows
	return nil
}
func (s *fakeStore) Delete(context.Context, int, int) error { return nil }
func (s *fakeStore) Get(_ context.Context, _, id int) (Recipe, error) {
	return Recipe{ID: id, Title: s.title}, nil
}
func (s *fakeStore) List(context.Context, int) ([]Recipe, error) { return nil, nil }

func solid(id int, name string, kcal float64) nutrition.Food {
	return nutrition.Food{ID: id, Name: name, Form: nutrition.FormSolid, Unit: nutrition.UnitG, UnitQuantity: 100, Calories: kcal}
}

func ingItem(name string, qty float64, cooks bool) ai.ParsedRecipeItem {
	return ai.ParsedRecipeItem{ParsedItem: ai.ParsedItem{Name: name, Quantity: qty, Unit: "g"}, Cooks: cooks}
}

type harness struct {
	s       *Service
	parser  *fakeParser
	matcher *fakeMatcher
	cooked  fakeCooked
	yields  *fakeYields
	foods   *fakeFoods
	store   *fakeStore
}

func newHarness(items ...ai.ParsedRecipeItem) *harness {
	h := &harness{
		parser: &fakeParser{out: ai.ParsedRecipe{Title: "Chicken Rice Bowl", Form: "solid", Items: items}},
		matcher: &fakeMatcher{byName: map[string]nutrition.Food{
			"ground chicken": solid(10, "Ground Chicken", 140),
			"rice":           solid(11, "Rice, dry", 360),
			"olive oil":      solid(12, "Olive Oil", 884),
			"zucchini":       solid(13, "Zucchini", 17),
		}},
		cooked: fakeCooked{byRaw: map[int]nutrition.Food{}},
		yields: &fakeYields{},
		foods:  &fakeFoods{},
		store:  &fakeStore{},
	}
	h.s = &Service{store: h.store, foods: h.foods, matcher: h.matcher, parser: h.parser, cooked: h.cooked, yields: h.yields}
	return h
}

func close6(a, b float64) bool { return math.Abs(a-b) < 1e-6 }

func TestDraft_ReturnsOnlyQuestion(t *testing.T) {
	chicken := ingItem("ground chicken", 500, true)
	chicken.BrandQuestion = true
	rice := ingItem("rice", 0, true)
	rice.QuantityMissing = true
	h := newHarness(chicken, rice)
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "ground chicken and rice"})
	if err != nil {
		t.Fatal(err)
	}
	if got.Question != "Which brand of ground chicken? How much rice?" {
		t.Errorf("question = %q", got.Question)
	}
	if got.Ingredients != nil || got.Title != "" || got.BatchSize != 0 || len(h.matcher.asked) != 0 {
		t.Errorf("only the question expected, got %+v (matcher asked %v)", got, h.matcher.asked)
	}
}

func TestDraft_SkipQuestionsBuildsCard(t *testing.T) {
	chicken := ingItem("ground chicken", 500, true)
	chicken.BrandQuestion = true
	h := newHarness(chicken, ingItem("olive oil", 15, false))
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x", SkipQuestions: true})
	if err != nil {
		t.Fatal(err)
	}
	if got.Question != "" || got.Title != "Chicken Rice Bowl" || got.Form != "solid" || len(got.Ingredients) != 2 {
		t.Fatalf("card = %+v", got)
	}
	ch, oil := got.Ingredients[0], got.Ingredients[1]
	if ch.CookedYield == nil || *ch.CookedYield != 0.75 {
		t.Errorf("chicken ratio = %v, want default 0.75", ch.CookedYield)
	}
	if oil.CookedYield != nil {
		t.Errorf("oil ratio = %v, want none", *oil.CookedYield)
	}
	if ch.Food == nil || ch.Food.ID != 10 || ch.Quantity != 500 || ch.EnteredQuantity != 500 || ch.EnteredUnit != "g" {
		t.Errorf("chicken = %+v", ch)
	}
	// 500 x 0.75 + 15 = 390 g; (700 + 132.6) kcal / 390 g x 100.
	if !close6(got.BatchSize, 390) || !close6(got.Per100.Calories, 832.6/390*100) {
		t.Errorf("batch %v per100 kcal %v", got.BatchSize, got.Per100.Calories)
	}
	if got.ServingSize != 100 {
		t.Errorf("default serving = %v, want 100 (solid)", got.ServingSize)
	}
}

func TestDefaultServingSize(t *testing.T) {
	if got := DefaultServingSize(nutrition.FormSolid, 990); got != 100 {
		t.Errorf("solid = %v, want 100", got)
	}
	if got := DefaultServingSize(nutrition.FormLiquid, 450); got != 450 {
		t.Errorf("liquid = %v, want batch 450", got)
	}
}

func TestDraft_UnresolvedRowCountsZero(t *testing.T) {
	h := newHarness(ingItem("olive oil", 15, false), ingItem("mystery", 100, false))
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x"})
	if err != nil {
		t.Fatal(err)
	}
	if got.Ingredients[1].ErrorKind != meals.ErrorKindNotFound || !close6(got.BatchSize, 15) {
		t.Errorf("mystery = %+v batch %v, want not_found and batch 15", got.Ingredients[1], got.BatchSize)
	}
}

func TestDraft_CookedItemGetsNoRatio(t *testing.T) {
	cooked := "cooked"
	rice := ingItem("rice", 300, true)
	rice.Preparation = &cooked
	chicken := ingItem("ground chicken", 200, true)
	h := newHarness(rice, chicken)
	cv := solid(20, "Ground Chicken (cooked)", 186)
	raw, y := 10, 0.75
	cv.CookedFromFoodID, cv.CookedYield = &raw, &y
	h.matcher.byName["ground chicken"] = cv // matched the user's cooked version
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x"})
	if err != nil {
		t.Fatal(err)
	}
	for _, ing := range got.Ingredients {
		if ing.CookedYield != nil {
			t.Errorf("%s ratio = %v, want none (already cooked weight)", ing.Name, *ing.CookedYield)
		}
	}
	if h.yields.calls != 0 {
		t.Errorf("estimator calls = %d, want 0", h.yields.calls)
	}
}

func TestDraft_UsesUsersCookedVersionRatio(t *testing.T) {
	h := newHarness(ingItem("ground chicken", 500, true))
	y := 0.82
	h.cooked.byRaw[10] = nutrition.Food{ID: 20, CookedYield: &y}
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x"})
	if err != nil {
		t.Fatal(err)
	}
	if r := got.Ingredients[0].CookedYield; r == nil || *r != 0.82 {
		t.Errorf("ratio = %v, want the user's 0.82 over the default 0.75", r)
	}
}

func TestDraft_EstimatorFillsUnknownRatio(t *testing.T) {
	h := newHarness(ingItem("zucchini", 400, true))
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x"})
	if err != nil {
		t.Fatal(err)
	}
	if r := got.Ingredients[0].CookedYield; r == nil || *r != 2.5 || h.yields.calls != 1 {
		t.Errorf("ratio = %v calls %d, want the estimator's 2.5", r, h.yields.calls)
	}
}

func kirklandLabel() DraftLabel {
	serving := 112.0
	return DraftLabel{Label: "Kirkland ground chicken", Food: nutrition.Food{
		Name: "Ground Chicken 93/7", Form: nutrition.FormSolid, Unit: nutrition.UnitG, UnitQuantity: 100,
		ServingSize: &serving, Calories: 150}}
}

func TestDraft_LabelledItemUsesLabelFood(t *testing.T) {
	chicken := ingItem("ground chicken", 500, true)
	idx := 0
	chicken.LabelIndex = &idx
	h := newHarness(chicken, ingItem("olive oil", 15, false))
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x", Labels: []DraftLabel{kirklandLabel()}})
	if err != nil {
		t.Fatal(err)
	}
	if len(h.parser.labels) != 1 || h.parser.labels[0] != "Kirkland ground chicken" {
		t.Errorf("parser labels = %v", h.parser.labels)
	}
	if len(h.matcher.asked) != 1 || h.matcher.asked[0] != "olive oil" {
		t.Errorf("matcher asked %v, want only olive oil (the label replaces the lookup)", h.matcher.asked)
	}
	ch := got.Ingredients[0]
	if !ch.FromLabel || ch.Food != nil || ch.Draft == nil || ch.Draft.Name != "Kirkland ground chicken" {
		t.Fatalf("chicken = %+v, want a label draft named by the label", ch)
	}
	if ch.Quantity != 500 || ch.Nutrition == nil || !close6(ch.Nutrition.Calories, 750) {
		t.Errorf("quantity %v nutrition %+v, want 500 g / 750 kcal", ch.Quantity, ch.Nutrition)
	}
	if ch.CookedYield == nil || *ch.CookedYield != 0.75 {
		t.Errorf("ratio = %v, want 0.75", ch.CookedYield)
	}
}

func TestDraft_UnmentionedLabelBecomesIngredient(t *testing.T) {
	whey := DraftLabel{Label: "Kirkland whey", Food: nutrition.Food{Name: "Whey", Form: nutrition.FormSolid, Calories: 380}}
	h := newHarness(ingItem("olive oil", 15, false))
	req := DraftRequest{Text: "x", Labels: []DraftLabel{whey}}
	got, err := h.s.Draft(context.Background(), 1, req)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(got.Question, "How much Kirkland whey?") || got.Ingredients != nil {
		t.Fatalf("response = %+v, want a question asking the label's amount", got)
	}

	req.SkipQuestions = true
	got, err = h.s.Draft(context.Background(), 1, req)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Ingredients) != 2 {
		t.Fatalf("ingredients = %+v, want olive oil plus the label", got.Ingredients)
	}
	w := got.Ingredients[1]
	if !w.FromLabel || w.Name != "Kirkland whey" || w.Draft == nil || w.Quantity != 0 || w.CookedYield != nil {
		t.Errorf("label ingredient = %+v", w)
	}
}

func brand(s string) *string { return &s }

func saveReq(ings ...SaveIngredient) SaveRequest {
	return SaveRequest{Title: "  Chicken Rice Bowl ", Form: "solid", Ingredients: ings}
}

func TestSave_BrandedEditedDraftIsGlobal(t *testing.T) {
	h := newHarness()
	d := solid(0, "Ground Chicken", 150)
	d.Brand = brand("Kirkland")
	rec, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{Draft: &d, Edited: true, Quantity: 500, CookedYield: ptr(0.75)}))
	if err != nil {
		t.Fatal(err)
	}
	if len(h.foods.calls) != 1 || h.foods.calls[0] != "CreateSharedFromUser(user)" {
		t.Errorf("calls = %v, want a global food with the user's values", h.foods.calls)
	}
	if rec.Title != "Chicken Rice Bowl" || len(h.store.created) != 1 || h.store.created[0].FoodID != 501 ||
		*h.store.created[0].CookedYield != 0.75 {
		t.Errorf("saved %q rows %+v", rec.Title, h.store.created)
	}
}

func TestSave_LabelDraftWithBrandIsGlobal(t *testing.T) {
	h := newHarness()
	d := solid(0, "Whey", 380)
	d.Brand = brand("Kirkland")
	if _, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{Draft: &d, FromLabel: true, Quantity: 30})); err != nil {
		t.Fatal(err)
	}
	if len(h.foods.calls) != 1 || h.foods.calls[0] != "CreateSharedFromUser(user)" {
		t.Errorf("calls = %v", h.foods.calls)
	}
}

func TestSave_BrandedUneditedDraftIsGlobalWithProviderValues(t *testing.T) {
	h := newHarness()
	d := solid(0, "Jasmine Rice", 360)
	d.Brand = brand("Lundberg")
	if _, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{Draft: &d, Quantity: 200})); err != nil {
		t.Fatal(err)
	}
	if len(h.foods.calls) != 1 || h.foods.calls[0] != "CreateSharedFromUser" {
		t.Errorf("calls = %v", h.foods.calls)
	}
}

func TestSave_UnbrandedEditedDraftIsPersonal(t *testing.T) {
	h := newHarness()
	d := solid(0, "Ground Chicken", 150)
	if _, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{Draft: &d, Edited: true, Quantity: 500})); err != nil {
		t.Fatal(err)
	}
	if len(h.foods.calls) != 1 || h.foods.calls[0] != "Personal" {
		t.Errorf("calls = %v, want a personal food", h.foods.calls)
	}
}

func TestSave_UnbrandedLabelDraftIsPersonal(t *testing.T) {
	h := newHarness()
	d := solid(0, "Ground Chicken", 150)
	if _, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{Draft: &d, FromLabel: true, Quantity: 500})); err != nil {
		t.Fatal(err)
	}
	if len(h.foods.calls) != 1 || h.foods.calls[0] != "Personal" {
		t.Errorf("calls = %v, want a personal food", h.foods.calls)
	}
}

func TestSave_UnbrandedUneditedDraftIsGlobal(t *testing.T) {
	h := newHarness()
	d := solid(0, "Olive Oil", 884)
	if _, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{Draft: &d, Quantity: 15})); err != nil {
		t.Fatal(err)
	}
	if len(h.foods.calls) != 1 || h.foods.calls[0] != "CreateShared" {
		t.Errorf("calls = %v, want a shared food", h.foods.calls)
	}
}

func TestSave_ExistingFoodUsedAsIs(t *testing.T) {
	h := newHarness()
	h.foods.visible = map[int]nutrition.Food{11: solid(11, "Rice", 360)}
	eq, eu := 1.0, "cup"
	if _, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{FoodID: intp(11), Quantity: 185, EnteredQuantity: &eq, EnteredUnit: &eu})); err != nil {
		t.Fatal(err)
	}
	row := h.store.created[0]
	if len(h.foods.calls) != 0 || row.FoodID != 11 || *row.EnteredQuantity != 1 || *row.EnteredUnit != "cup" {
		t.Errorf("calls %v row %+v", h.foods.calls, row)
	}
}

func TestSave_PassesServingSize(t *testing.T) {
	h := newHarness()
	h.foods.visible = map[int]nutrition.Food{11: solid(11, "Rice", 360)}
	req := saveReq(SaveIngredient{FoodID: intp(11), Quantity: 185})
	req.ServingSize = ptr(250)
	if _, err := h.s.Save(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if h.store.serving == nil || *h.store.serving != 250 {
		t.Errorf("serving = %v, want 250", h.store.serving)
	}
	req.ServingSize = nil
	if _, err := h.s.Replace(context.Background(), 1, 1, req); err != nil {
		t.Fatal(err)
	}
	if h.store.serving != nil {
		t.Errorf("serving = %v, want nil (default)", *h.store.serving)
	}
}

func TestSave_RejectsRecipeIngredient(t *testing.T) {
	h := newHarness()
	bowl := solid(40, "Chicken rice bowl", 150)
	bowl.IsRecipe = true
	h.foods.visible = map[int]nutrition.Food{40: bowl}
	_, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{FoodID: intp(40), Quantity: 100}))
	if !errors.Is(err, ErrRecipeInRecipe) {
		t.Errorf("err = %v, want ErrRecipeInRecipe", err)
	}
	if h.store.created != nil {
		t.Error("nothing should be saved")
	}
}

func TestSave_RejectsInvisibleFood(t *testing.T) {
	h := newHarness()
	_, err := h.s.Save(context.Background(), 1, saveReq(SaveIngredient{FoodID: intp(99), Quantity: 100}))
	if !errors.Is(err, foods.ErrFoodNotVisible) {
		t.Errorf("err = %v, want ErrFoodNotVisible", err)
	}
}

func TestSave_ValidatesInput(t *testing.T) {
	d := solid(0, "Olive Oil", 884)
	ok := SaveIngredient{Draft: &d, Quantity: 15}
	cases := map[string]SaveRequest{
		"blank title":   {Title: "  ", Form: "solid", Ingredients: []SaveIngredient{ok}},
		"bad form":      {Title: "x", Form: "gas", Ingredients: []SaveIngredient{ok}},
		"no rows":       {Title: "x", Form: "solid"},
		"zero quantity": saveReq(SaveIngredient{Draft: &d}),
		"low ratio":     saveReq(SaveIngredient{Draft: &d, Quantity: 15, CookedYield: ptr(0.1)}),
		"high ratio":    saveReq(SaveIngredient{Draft: &d, Quantity: 15, CookedYield: ptr(5.5)}),
		"both":          saveReq(SaveIngredient{FoodID: intp(11), Draft: &d, Quantity: 15}),
		"neither":       saveReq(SaveIngredient{Quantity: 15}),
		"zero serving":  {Title: "x", Form: "solid", ServingSize: ptr(0), Ingredients: []SaveIngredient{ok}},
		"neg serving":   {Title: "x", Form: "solid", ServingSize: ptr(-5), Ingredients: []SaveIngredient{ok}},
		"inf serving":   {Title: "x", Form: "solid", ServingSize: ptr(math.Inf(1)), Ingredients: []SaveIngredient{ok}},
	}
	for name, req := range cases {
		h := newHarness()
		if _, err := h.s.Save(context.Background(), 1, req); !errors.Is(err, ErrInvalidRecipe) {
			t.Errorf("%s: err = %v, want ErrInvalidRecipe", name, err)
		}
		if len(h.foods.calls) != 0 || h.store.created != nil {
			t.Errorf("%s: nothing should be written", name)
		}
	}
}

func intp(v int) *int { return &v }

func TestDraft_BadLabelIndexIgnored(t *testing.T) {
	chicken := ingItem("ground chicken", 500, true)
	bad := 3
	chicken.LabelIndex = &bad
	h := newHarness(chicken)
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x"})
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Ingredients) != 1 || got.Ingredients[0].FromLabel || got.Ingredients[0].Food == nil {
		t.Errorf("ingredients = %+v, want the looked-up chicken", got.Ingredients)
	}
}

func TestDraft_LabelBrandFromPhotoElsePromptItem(t *testing.T) {
	chicken := ingItem("ground chicken", 500, true)
	chicken.Brand = brand("Kirkland")
	whey := ingItem("whey", 30, false)
	whey.Brand = brand("Kirkland")
	i0, i1 := 0, 1
	chicken.LabelIndex, whey.LabelIndex = &i0, &i1
	photoBranded := DraftLabel{Label: "Optimum whey", Food: nutrition.Food{Name: "Whey", Brand: brand("Optimum Nutrition"), Form: nutrition.FormSolid, Calories: 380}}
	h := newHarness(chicken, whey)
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x", Labels: []DraftLabel{kirklandLabel(), photoBranded}})
	if err != nil {
		t.Fatal(err)
	}
	if b := got.Ingredients[0].Draft.Brand; b == nil || *b != "Kirkland" {
		t.Errorf("unbranded photo: brand = %v, want the prompt's Kirkland", b)
	}
	if b := got.Ingredients[1].Draft.Brand; b == nil || *b != "Optimum Nutrition" {
		t.Errorf("branded photo: brand = %v, want the photo's", b)
	}
}

func TestDraft_CookedWeightSkipsRatios(t *testing.T) {
	h := newHarness(ingItem("ground chicken", 500, true), ingItem("zucchini", 300, true), ingItem("olive oil", 15, false))
	h.parser.out.CookedWeight = &ai.ParsedAmount{Quantity: 1.5, Unit: "lb"}
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x", SkipQuestions: true})
	if err != nil {
		t.Fatal(err)
	}
	for _, ing := range got.Ingredients {
		if ing.CookedYield != nil {
			t.Errorf("%s ratio = %v, want none (batch was weighed)", ing.Name, *ing.CookedYield)
		}
	}
	if h.yields.calls != 0 {
		t.Errorf("estimator called %d times, want 0", h.yields.calls)
	}
	w := 1.5 * 453.592
	if got.CookedWeight == nil || !close6(*got.CookedWeight, w) || !close6(got.BatchSize, w) {
		t.Fatalf("cooked weight %v batch %v, want %v", got.CookedWeight, got.BatchSize, w)
	}
	// (700 + 51 + 132.6) kcal over the weighed batch.
	if !close6(got.Per100.Calories, 883.6/w*100) {
		t.Errorf("per100 kcal = %v", got.Per100.Calories)
	}
}

func TestDraft_CookedWeightInWrongUnitFallsBackToRatios(t *testing.T) {
	h := newHarness(ingItem("ground chicken", 500, true))
	h.parser.out.CookedWeight = &ai.ParsedAmount{Quantity: 400, Unit: "ml"}
	got, err := h.s.Draft(context.Background(), 1, DraftRequest{Text: "x", SkipQuestions: true})
	if err != nil {
		t.Fatal(err)
	}
	if got.CookedWeight != nil || got.Ingredients[0].CookedYield == nil {
		t.Errorf("ml for a solid should be ignored: weight %v ratio %v", got.CookedWeight, got.Ingredients[0].CookedYield)
	}
}

func TestSave_PassesCookedWeightAndValidatesIt(t *testing.T) {
	h := newHarness()
	h.foods.visible = map[int]nutrition.Food{11: solid(11, "Rice", 360)}
	req := saveReq(SaveIngredient{FoodID: intp(11), Quantity: 185})
	req.CookedWeight = ptr(520)
	if _, err := h.s.Save(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if h.store.cooked == nil || *h.store.cooked != 520 {
		t.Errorf("cooked weight = %v, want 520", h.store.cooked)
	}
	req.CookedWeight = ptr(0)
	if _, err := h.s.Save(context.Background(), 1, req); !errors.Is(err, ErrInvalidRecipe) {
		t.Errorf("zero cooked weight: err = %v, want ErrInvalidRecipe", err)
	}
}
