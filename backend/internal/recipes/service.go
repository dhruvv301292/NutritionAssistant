package recipes

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/meals"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"golang.org/x/sync/errgroup"
)

var (
	// ErrInvalidRecipe covers bad input to Save / Replace.
	ErrInvalidRecipe = errors.New("invalid recipe")
	// ErrRecipeInRecipe is returned when an ingredient is a recipe's food.
	ErrRecipeInRecipe = errors.New("a recipe cannot be an ingredient of a recipe")
)

// The service's dependencies are small interfaces so tests run without the
// AI or a database.
type (
	recipeParser interface {
		ParseRecipe(ctx context.Context, text string, labels []string) (ai.ParsedRecipe, error)
	}
	ingredientMatcher interface {
		ResolveIngredients(ctx context.Context, userID int, items []meals.ItemRequest) []meals.ItemResult
	}
	// cookedVersions is foods.Repository: the user's cooked version of a
	// raw food, whose ratio an ingredient reuses.
	cookedVersions interface {
		GetCookedVersion(ctx context.Context, userID, rawID int) (nutrition.Food, error)
	}
	// ingredientFoods is foods.Service: visibility checks and saving
	// ingredient foods.
	ingredientFoods interface {
		GetVisible(ctx context.Context, userID, id int) (nutrition.Food, error)
		CreateShared(ctx context.Context, draft nutrition.Food) (nutrition.Food, error)
		CreateSharedFromUser(ctx context.Context, userID int, draft nutrition.Food, userValues bool) (nutrition.Food, error)
		SaveLabelFood(ctx context.Context, userID int, draft nutrition.Food) (nutrition.Food, error)
	}
	recipeStore interface {
		Create(ctx context.Context, userID int, title, form string, servingSize, cookedWeight *float64, rows []IngredientRow) (int, error)
		Update(ctx context.Context, userID, id int, title, form string, servingSize, cookedWeight *float64, rows []IngredientRow) error
		Delete(ctx context.Context, userID, id int) error
		Get(ctx context.Context, userID, id int) (Recipe, error)
		List(ctx context.Context, userID int) ([]Recipe, error)
	}
)

type Service struct {
	store   recipeStore
	foods   ingredientFoods
	matcher ingredientMatcher
	parser  recipeParser
	cooked  cookedVersions
	yields  foods.YieldEstimator // may be nil
}

func NewService(store *Repository, foodService *foods.Service, foodRepo *foods.Repository,
	matcher *meals.Matcher, parser *ai.Client, yields foods.YieldEstimator) *Service {
	return &Service{store: store, foods: foodService, matcher: matcher, parser: parser, cooked: foodRepo, yields: yields}
}

// DraftLabel is a nutrition-label photo's values, named by the user.
type DraftLabel struct {
	Label string         `json:"label"`
	Food  nutrition.Food `json:"values"`
}

type DraftRequest struct {
	Text          string       `json:"text"`
	SkipQuestions bool         `json:"skip_questions"`
	Labels        []DraftLabel `json:"labels"`
}

// DraftIngredient is one card row. Like a meal item it has a saved Food, an
// unsaved Draft or Candidates; Quantity is in that food's basis (g or ml),
// EnteredQuantity/EnteredUnit are what the user said. CookedYield nil means
// the weight does not change.
type DraftIngredient struct {
	Name            string               `json:"name"`
	Brand           *string              `json:"brand,omitempty"`
	Food            *nutrition.Food      `json:"food,omitempty"`
	Draft           *nutrition.Food      `json:"draft,omitempty"`
	Candidates      []meals.Candidate    `json:"candidates,omitempty"`
	Quantity        float64              `json:"quantity"`
	Unit            string               `json:"unit"`
	CookedYield     *float64             `json:"cooked_yield"`
	EnteredQuantity float64              `json:"entered_quantity"`
	EnteredUnit     string               `json:"entered_unit"`
	Nutrition       *nutrition.Nutrition `json:"nutrition,omitempty"`
	ErrorKind       string               `json:"error_kind,omitempty"`
	FromLabel       bool                 `json:"from_label"`
}

// DraftResponse is the follow-up question, or (Question empty) the card.
// ServingSize is the default serving for the card's form and batch.
type DraftResponse struct {
	Question    string              `json:"question,omitempty"`
	Title       string              `json:"title,omitempty"`
	Form        string              `json:"form,omitempty"`
	Ingredients []DraftIngredient   `json:"ingredients,omitempty"`
	BatchSize   float64             `json:"batch_size"`
	ServingSize float64             `json:"serving_size"`
	Per100      nutrition.Nutrition `json:"per_100"`
	// CookedWeight is the finished batch the user weighed (g or ml); when
	// set, no cooking ratios are worked out.
	CookedWeight *float64 `json:"cooked_weight"`
}

// Draft parses a recipe description into a card without saving anything:
// the follow-up question when the parse flags missing brands or amounts
// (unless SkipQuestions), else matched ingredients with cooking ratios and
// the batch size and per-100 values.
func (s *Service) Draft(ctx context.Context, userID int, req DraftRequest) (DraftResponse, error) {
	names := make([]string, len(req.Labels))
	for i, l := range req.Labels {
		names[i] = strings.TrimSpace(l.Label)
	}
	parsed, err := s.parser.ParseRecipe(ctx, req.Text, names)
	if err != nil {
		return DraftResponse{}, err
	}
	items := withUnassignedLabels(parsed.Items, req.Labels, names)
	if q := Question(items); q != "" && !req.SkipQuestions {
		return DraftResponse{Question: q}, nil
	}

	ings := make([]DraftIngredient, len(items))
	var lookups []meals.ItemRequest
	var lookupAt []int
	for i, it := range items {
		if it.LabelIndex != nil {
			ings[i] = labelIngredient(it, req.Labels[*it.LabelIndex].Food, names[*it.LabelIndex])
			continue
		}
		lookups = append(lookups, itemRequest(it))
		lookupAt = append(lookupAt, i)
	}
	for j, r := range s.matcher.ResolveIngredients(ctx, userID, lookups) {
		ings[lookupAt[j]] = fromItemResult(r)
	}

	// A batch weighed after cooking already says how much the cooking
	// changed: no per-ingredient ratios needed.
	cookedWeight := batchWeight(parsed.CookedWeight, parsed.Form)
	if cookedWeight == nil {
		g, gctx := errgroup.WithContext(ctx)
		for i := range ings {
			i := i
			g.Go(func() error {
				ings[i].CookedYield = s.ratio(gctx, userID, items[i], ings[i])
				return nil
			})
		}
		_ = g.Wait() // ratio errors mean "no ratio", never fail the draft
	}

	resp := DraftResponse{Title: parsed.Title, Form: parsed.Form, Ingredients: ings, CookedWeight: cookedWeight}
	resp.Per100, resp.BatchSize = totals(ings, cookedWeight)
	resp.ServingSize = DefaultServingSize(resp.Form, resp.BatchSize)
	return resp, nil
}

// batchWeight is the weighed batch in the recipe's basis unit (g for
// solids, ml for drinks), or nil when not given or in a unit that does not
// fit (a weight for a drink).
func batchWeight(a *ai.ParsedAmount, form string) *float64 {
	if a == nil {
		return nil
	}
	w, err := nutrition.ToBasis(a.Quantity, nutrition.NormalizeUnit(a.Unit), nutrition.Food{Unit: nutrition.UnitForForm(form)})
	if err != nil || !(w > 0) {
		return nil
	}
	return &w
}

// withUnassignedLabels returns items with every label photo claimed by
// exactly one item: an index out of range or already claimed is dropped,
// and each unclaimed label becomes its own ingredient, named by its label
// with the amount missing (so it is asked about).
func withUnassignedLabels(parsed []ai.ParsedRecipeItem, labels []DraftLabel, names []string) []ai.ParsedRecipeItem {
	items := append([]ai.ParsedRecipeItem(nil), parsed...)
	used := make([]bool, len(labels))
	for i := range items {
		idx := items[i].LabelIndex
		if idx == nil {
			continue
		}
		if *idx < 0 || *idx >= len(labels) || used[*idx] {
			items[i].LabelIndex = nil
			continue
		}
		used[*idx] = true
	}
	for i, l := range labels {
		if used[i] {
			continue
		}
		idx := i
		items = append(items, ai.ParsedRecipeItem{
			ParsedItem:      ai.ParsedItem{Name: names[i], Unit: nutrition.UnitForForm(l.Food.Form), Brand: l.Food.Brand},
			QuantityMissing: true,
			LabelIndex:      &idx,
		})
	}
	return items
}

func itemRequest(it ai.ParsedRecipeItem) meals.ItemRequest {
	return meals.ItemRequest{FoodName: it.Name, Quantity: it.Quantity, Unit: nutrition.NormalizeUnit(it.Unit),
		Preparation: it.Preparation, Brand: it.Brand, EstimatedGrams: it.VolumeInG}
}

func fromItemResult(r meals.ItemResult) DraftIngredient {
	return DraftIngredient{Name: r.FoodName, Brand: r.Brand, Food: r.MatchedFood, Draft: r.Draft,
		Candidates: r.Candidates, Quantity: r.Quantity, Unit: r.Unit, EnteredQuantity: r.ParsedQuantity,
		EnteredUnit: r.ParsedUnit, Nutrition: r.Nutrition, ErrorKind: r.ErrorKind}
}

// labelIngredient uses a label photo's values as the item's draft food,
// named by the user's label.
func labelIngredient(it ai.ParsedRecipeItem, labelFood nutrition.Food, label string) DraftIngredient {
	d := labelFood
	d.ID = 0
	d.Name = label
	if d.Form != nutrition.FormLiquid {
		d.Form = nutrition.FormSolid
	}
	d.Unit, d.UnitQuantity = nutrition.UnitForForm(d.Form), 100
	if d.Brand == nil {
		d.Brand = it.Brand
	}
	unit := nutrition.NormalizeUnit(it.Unit)
	ing := DraftIngredient{Name: label, Brand: d.Brand, Draft: &d, Unit: d.Unit,
		EnteredQuantity: it.Quantity, EnteredUnit: unit, FromLabel: true}
	q, err := nutrition.ToBasis(it.Quantity, unit, d)
	if errors.Is(err, nutrition.ErrUnitMismatch) && d.Unit == nutrition.UnitG && it.VolumeInG != nil && *it.VolumeInG > 0 {
		q, err = *it.VolumeInG, nil
	}
	if err == nil {
		var n nutrition.Nutrition
		if n, err = nutrition.CalculateNutrition(d, q, d.Unit); err == nil {
			ing.Quantity, ing.Nutrition = q, &n
		}
	}
	if err != nil {
		ing.ErrorKind = meals.ErrorKindUnitConversion
	}
	return ing
}

// ratio is the ingredient's cooked/raw weight ratio, or nil (no change):
// only for items that cook and are not already weighed cooked; then the
// user's cooked version's ratio, else the default, else the AI estimate.
func (s *Service) ratio(ctx context.Context, userID int, it ai.ParsedRecipeItem, ing DraftIngredient) *float64 {
	if !it.Cooks || (it.Preparation != nil && nutrition.IsCookedWord(*it.Preparation)) {
		return nil
	}
	food := ing.Food
	if food == nil {
		food = ing.Draft
	}
	name := it.Name
	if food != nil {
		if food.CookedFromFoodID != nil || food.Form == nutrition.FormLiquid || nutrition.IsCookedWord(food.Name) {
			return nil
		}
		if food.ID > 0 {
			cv, err := s.cooked.GetCookedVersion(ctx, userID, food.ID)
			if err == nil && cv.CookedYield != nil && validYield(*cv.CookedYield) {
				return cv.CookedYield
			}
			if err != nil && !errors.Is(err, foods.ErrNotFound) {
				log.Printf("cooked version of food %d: %v", food.ID, err)
			}
		}
		name = food.Name
	}
	for _, n := range []string{name, it.Name} {
		if y, ok := foods.DefaultCookedYield(n); ok {
			return &y
		}
	}
	if s.yields == nil {
		return nil
	}
	y, err := s.yields.EstimateCookedYield(ctx, name)
	if err != nil {
		log.Printf("cooked yield estimate for %q: %v", name, err)
		return nil
	}
	if !validYield(y) {
		return nil
	}
	return &y
}

func validYield(y float64) bool { return y >= foods.MinCookedYield && y <= foods.MaxCookedYield }

// totals is the card's per-100 values and batch size; rows without a
// resolved food or amount count as zero.
func totals(ings []DraftIngredient, cookedWeight *float64) (nutrition.Nutrition, float64) {
	var resolved []Ingredient
	for _, ing := range ings {
		food := ing.Food
		if food == nil {
			food = ing.Draft
		}
		if food == nil || ing.Nutrition == nil || ing.ErrorKind != "" {
			continue
		}
		resolved = append(resolved, Ingredient{Food: *food, Quantity: ing.Quantity, CookedYield: ing.CookedYield})
	}
	per100, size, err := Per100(resolved, cookedWeight)
	if err != nil {
		return nutrition.Nutrition{}, 0
	}
	return per100, size
}

// SaveIngredient is one card row being saved: an existing food (FoodID) or
// an unsaved Draft. Edited / FromLabel say the draft's values are the
// user's (edited on the card, or read from their label photo).
type SaveIngredient struct {
	FoodID          *int            `json:"food_id"`
	Draft           *nutrition.Food `json:"draft"`
	Edited          bool            `json:"edited"`
	FromLabel       bool            `json:"from_label"`
	Quantity        float64         `json:"quantity"`
	CookedYield     *float64        `json:"cooked_yield"`
	EnteredQuantity *float64        `json:"entered_quantity"`
	EnteredUnit     *string         `json:"entered_unit"`
}

// SaveRequest is a recipe being saved. ServingSize (g or ml) is the user's
// serving; nil means DefaultServingSize. CookedWeight (g or ml) is the
// finished batch as weighed; nil means estimate it from cooking ratios.
type SaveRequest struct {
	Title        string           `json:"title"`
	Form         string           `json:"form"`
	ServingSize  *float64         `json:"serving_size"`
	CookedWeight *float64         `json:"cooked_weight"`
	Ingredients  []SaveIngredient `json:"ingredients"`
}

// Save validates the recipe, saves its new ingredient foods and creates
// the recipe with its linked food.
func (s *Service) Save(ctx context.Context, userID int, req SaveRequest) (Recipe, error) {
	title, rows, err := s.prepare(ctx, userID, req)
	if err != nil {
		return Recipe{}, err
	}
	id, err := s.store.Create(ctx, userID, title, req.Form, req.ServingSize, req.CookedWeight, rows)
	if err != nil {
		return Recipe{}, err
	}
	return s.store.Get(ctx, userID, id)
}

// Replace is Save for an existing recipe: title, form, serving size and
// ingredients are replaced. ErrNotFound if it is not userID's.
func (s *Service) Replace(ctx context.Context, userID, id int, req SaveRequest) (Recipe, error) {
	if _, err := s.store.Get(ctx, userID, id); err != nil {
		return Recipe{}, err
	}
	title, rows, err := s.prepare(ctx, userID, req)
	if err != nil {
		return Recipe{}, err
	}
	if err := s.store.Update(ctx, userID, id, title, req.Form, req.ServingSize, req.CookedWeight, rows); err != nil {
		return Recipe{}, err
	}
	return s.store.Get(ctx, userID, id)
}

func (s *Service) Get(ctx context.Context, userID, id int) (Recipe, error) {
	return s.store.Get(ctx, userID, id)
}

func (s *Service) List(ctx context.Context, userID int) ([]Recipe, error) {
	return s.store.List(ctx, userID)
}

func (s *Service) Delete(ctx context.Context, userID, id int) error {
	return s.store.Delete(ctx, userID, id)
}

// prepare validates req (nothing is written until all of it is valid),
// checks every existing ingredient food is visible to userID and not a
// recipe, then saves the draft ingredient foods and returns the rows.
func (s *Service) prepare(ctx context.Context, userID int, req SaveRequest) (string, []IngredientRow, error) {
	title := strings.TrimSpace(req.Title)
	if title == "" {
		return "", nil, fmt.Errorf("%w: title cannot be blank", ErrInvalidRecipe)
	}
	if req.Form != nutrition.FormSolid && req.Form != nutrition.FormLiquid {
		return "", nil, fmt.Errorf("%w: form must be solid or liquid", ErrInvalidRecipe)
	}
	if sz := req.ServingSize; sz != nil && (!(*sz > 0) || math.IsInf(*sz, 0) || *sz >= 1e7) {
		return "", nil, fmt.Errorf("%w: serving size must be greater than 0", ErrInvalidRecipe)
	}
	if w := req.CookedWeight; w != nil && (!(*w > 0) || math.IsInf(*w, 0) || *w >= 1e7) {
		return "", nil, fmt.Errorf("%w: cooked weight must be greater than 0", ErrInvalidRecipe)
	}
	if len(req.Ingredients) == 0 {
		return "", nil, fmt.Errorf("%w: needs at least one ingredient", ErrInvalidRecipe)
	}
	for i, ing := range req.Ingredients {
		if err := validateIngredient(ing); err != nil {
			return "", nil, fmt.Errorf("%w: ingredient %d: %v", ErrInvalidRecipe, i+1, err)
		}
	}

	ids := make([]int, len(req.Ingredients))
	for i, ing := range req.Ingredients {
		if ing.FoodID == nil {
			continue
		}
		f, err := s.visible(ctx, userID, *ing.FoodID)
		if err != nil {
			return "", nil, err
		}
		ids[i] = f.ID
	}
	for i, ing := range req.Ingredients {
		if ing.Draft == nil {
			continue
		}
		saved, err := s.saveDraft(ctx, userID, ing)
		if err != nil {
			return "", nil, err
		}
		if saved.OwnerUserID == nil {
			// An existing shared food: use the user's copy of it if they have one.
			if saved, err = s.visible(ctx, userID, saved.ID); err != nil {
				return "", nil, err
			}
		}
		ids[i] = saved.ID
	}

	rows := make([]IngredientRow, len(req.Ingredients))
	for i, ing := range req.Ingredients {
		rows[i] = IngredientRow{FoodID: ids[i], Quantity: ing.Quantity, CookedYield: ing.CookedYield,
			EnteredQuantity: ing.EnteredQuantity, EnteredUnit: ing.EnteredUnit}
	}
	return title, rows, nil
}

func validateIngredient(ing SaveIngredient) error {
	if (ing.FoodID == nil) == (ing.Draft == nil) {
		return errors.New("give exactly one of food_id or draft")
	}
	if !(ing.Quantity > 0) || math.IsInf(ing.Quantity, 0) {
		return errors.New("quantity must be greater than 0")
	}
	if ing.CookedYield != nil && !validYield(*ing.CookedYield) {
		return fmt.Errorf("ratio must be between %v and %v", foods.MinCookedYield, foods.MaxCookedYield)
	}
	if d := ing.Draft; d != nil {
		if strings.TrimSpace(d.Name) == "" {
			return errors.New("draft needs a name")
		}
		if d.Calories < 0 || d.Protein < 0 || d.Carbs < 0 || d.Fat < 0 || d.Fiber < 0 || d.Sodium < 0 {
			return errors.New("nutrients cannot be negative")
		}
	}
	return nil
}

// visible is food id as userID sees it; another user's food is
// ErrFoodNotVisible and a recipe food ErrRecipeInRecipe.
func (s *Service) visible(ctx context.Context, userID, id int) (nutrition.Food, error) {
	f, err := s.foods.GetVisible(ctx, userID, id)
	if errors.Is(err, foods.ErrNotFound) {
		return nutrition.Food{}, foods.ErrFoodNotVisible
	}
	if err != nil {
		return nutrition.Food{}, err
	}
	if f.IsRecipe {
		return nutrition.Food{}, ErrRecipeInRecipe
	}
	return f, nil
}

// saveDraft applies the recipe ingredient rules: a branded draft becomes a
// global food (source 'user' when the values are the user's); an unbranded
// one is personal when the values are the user's, else global.
func (s *Service) saveDraft(ctx context.Context, userID int, ing SaveIngredient) (nutrition.Food, error) {
	d := *ing.Draft
	d.ID, d.OwnerUserID, d.BasedOnFoodID, d.CookedFromFoodID, d.CookedYield, d.IsRecipe = 0, nil, nil, nil, nil, false
	if d.Form != nutrition.FormLiquid {
		d.Form = nutrition.FormSolid
	}
	userValues := ing.Edited || ing.FromLabel
	switch {
	case d.Brand != nil && strings.TrimSpace(*d.Brand) != "":
		return s.foods.CreateSharedFromUser(ctx, userID, d, userValues)
	case userValues:
		d.Brand = nil
		return s.foods.SaveLabelFood(ctx, userID, d)
	default:
		d.Brand = nil
		return s.foods.CreateShared(ctx, d)
	}
}
