package foods

import (
	"context"
	"errors"
	"fmt"
	"math"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// fakeStore records which write path SaveValues took.
type fakeStore struct {
	byID      map[int]nutrition.Food
	cooked    map[int]nutrition.Food // by raw food id
	calls     []string
	last      Values
	lastYield float64
	// sharedExists makes InsertSharedFromUser find an existing global food.
	sharedExists bool
}

func (f *fakeStore) GetCookedVersion(_ context.Context, _, rawID int) (nutrition.Food, error) {
	if c, ok := f.cooked[rawID]; ok {
		return c, nil
	}
	return nutrition.Food{}, ErrNotFound
}
func (f *fakeStore) UpsertCookedVersion(_ context.Context, userID int, raw nutrition.Food, yield float64) (nutrition.Food, error) {
	f.calls = append(f.calls, "UpsertCookedVersion")
	f.lastYield = yield
	return nutrition.Food{ID: 60, OwnerUserID: &userID, CookedFromFoodID: &raw.ID, CookedYield: &yield}, nil
}
func (f *fakeStore) SetCookedYield(_ context.Context, _, cookedID int, yield float64) (nutrition.Food, error) {
	f.calls = append(f.calls, "SetCookedYield")
	f.lastYield = yield
	return nutrition.Food{ID: cookedID, CookedYield: &yield}, nil
}
func (f *fakeStore) SyncCookedVersion(context.Context, int, int) error {
	f.calls = append(f.calls, "SyncCookedVersion")
	return nil
}

func (f *fakeStore) GetForUser(ctx context.Context, _, id int) (nutrition.Food, error) {
	return f.GetByID(ctx, id)
}
func (f *fakeStore) GetByID(_ context.Context, id int) (nutrition.Food, error) {
	food, ok := f.byID[id]
	if !ok {
		return nutrition.Food{}, ErrNotFound
	}
	return food, nil
}
func (f *fakeStore) InsertShared(_ context.Context, food nutrition.Food) (nutrition.Food, error) {
	f.calls = append(f.calls, "InsertShared")
	food.ID = 100
	return food, nil
}
func (f *fakeStore) InsertSharedFromUser(_ context.Context, food nutrition.Food) (nutrition.Food, bool, error) {
	f.calls = append(f.calls, "InsertSharedFromUser")
	food.ID = 100
	return food, !f.sharedExists, nil
}
func (f *fakeStore) UpsertCopy(_ context.Context, userID, baseID int, v Values) (nutrition.Food, error) {
	f.calls = append(f.calls, "UpsertCopy")
	f.last = v
	return nutrition.Food{ID: 101, OwnerUserID: &userID, BasedOnFoodID: &baseID}, nil
}
func (f *fakeStore) InsertUserOnly(_ context.Context, userID int, name string, _ *string, v Values) (nutrition.Food, error) {
	f.calls = append(f.calls, "InsertUserOnly")
	f.last = v
	return nutrition.Food{ID: 102, Name: name, OwnerUserID: &userID, Unit: nutrition.UnitForForm(v.Form)}, nil
}
func (f *fakeStore) UpdateOwned(_ context.Context, userID, foodID int, v Values) (nutrition.Food, error) {
	f.calls = append(f.calls, "UpdateOwned")
	f.last = v
	return nutrition.Food{ID: foodID, OwnerUserID: &userID}, nil
}
func (f *fakeStore) SearchWithScore(context.Context, int, string, bool) ([]ScoredFood, error) {
	return nil, nil
}
func (f *fakeStore) SearchBranded(context.Context, int, string, string, bool) ([]ScoredFood, error) {
	return nil, nil
}

func intp(v int) *int { return &v }

func labelReq() SaveValuesRequest {
	return SaveValuesRequest{Form: nutrition.FormSolid, ServingSize: 31,
		PerServing: nutrition.Nutrition{Calories: 120, Protein: 24, Carbs: 3, Fat: 1.5}}
}

func newTestService(byID map[int]nutrition.Food) (*Service, *fakeStore) {
	st := &fakeStore{byID: byID}
	return &Service{repo: st}, st
}

func TestSaveValues_DraftCreatesUserOnlyFood(t *testing.T) {
	s, st := newTestService(nil)
	req := labelReq()
	req.Draft = &nutrition.Food{Name: "Quest Protein Shake", Form: nutrition.FormSolid, Source: "llm"}
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if len(st.calls) != 1 || st.calls[0] != "InsertUserOnly" {
		t.Errorf("calls = %v, want only InsertUserOnly (rejected AI values never saved shared)", st.calls)
	}
}

func TestSaveValues_SharedBaseCreatesCopy(t *testing.T) {
	s, st := newTestService(map[int]nutrition.Food{5: {ID: 5, Name: "Whey Protein", Form: nutrition.FormSolid}})
	req := labelReq()
	req.BaseFoodID = intp(5)
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if len(st.calls) != 2 || st.calls[0] != "UpsertCopy" || st.calls[1] != "SyncCookedVersion" {
		t.Fatalf("calls = %v, want UpsertCopy then SyncCookedVersion", st.calls)
	}
	if math.Abs(st.last.Per100.Calories-387.0968) > 1e-3 {
		t.Errorf("per-100 calories = %v, want ≈387.10", st.last.Per100.Calories)
	}
	if st.last.ServingSize == nil || *st.last.ServingSize != 31 {
		t.Errorf("serving size = %v, want 31", st.last.ServingSize)
	}
}

func TestSaveValues_SecondSaveUpdatesCopy(t *testing.T) {
	s, st := newTestService(map[int]nutrition.Food{
		9: {ID: 9, Name: "Whey Protein", OwnerUserID: intp(1), BasedOnFoodID: intp(5)},
	})
	req := labelReq()
	req.BaseFoodID = intp(9)
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if len(st.calls) != 2 || st.calls[0] != "UpdateOwned" || st.calls[1] != "SyncCookedVersion" {
		t.Errorf("calls = %v, want UpdateOwned then SyncCookedVersion", st.calls)
	}
}

func TestSaveValues_OtherUsersFoodRejected(t *testing.T) {
	s, st := newTestService(map[int]nutrition.Food{9: {ID: 9, OwnerUserID: intp(2)}})
	req := labelReq()
	req.BaseFoodID = intp(9)
	if _, err := s.SaveValues(context.Background(), 1, req); !errors.Is(err, ErrFoodNotVisible) {
		t.Errorf("err = %v, want ErrFoodNotVisible", err)
	}
	if len(st.calls) != 0 {
		t.Errorf("no writes expected, got %v", st.calls)
	}
}

func TestSaveValues_RejectsZeroServing(t *testing.T) {
	s, _ := newTestService(map[int]nutrition.Food{5: {ID: 5}})
	req := labelReq()
	req.BaseFoodID = intp(5)
	req.ServingSize = 0
	if _, err := s.SaveValues(context.Background(), 1, req); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
}

func TestSaveValues_RejectsNegativeNutrient(t *testing.T) {
	s, _ := newTestService(map[int]nutrition.Food{5: {ID: 5}})
	req := labelReq()
	req.BaseFoodID = intp(5)
	req.PerServing.Fat = -1
	if _, err := s.SaveValues(context.Background(), 1, req); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
}

func TestSaveValues_RejectsBothBaseAndDraft(t *testing.T) {
	s, _ := newTestService(map[int]nutrition.Food{5: {ID: 5}})
	req := labelReq()
	req.BaseFoodID = intp(5)
	req.Draft = &nutrition.Food{Name: "x"}
	if _, err := s.SaveValues(context.Background(), 1, req); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
}

func TestSaveValues_FormSetsUnit(t *testing.T) {
	s, st := newTestService(nil)
	req := labelReq()
	req.Form = nutrition.FormLiquid
	req.Draft = &nutrition.Food{Name: "Diet Coke"}
	got, err := s.SaveValues(context.Background(), 1, req)
	if err != nil {
		t.Fatal(err)
	}
	if st.last.Form != nutrition.FormLiquid || got.Unit != nutrition.UnitML {
		t.Errorf("form %q unit %q, want liquid/ml", st.last.Form, got.Unit)
	}
}

func TestCreateShared_DefaultsSourceToLLM(t *testing.T) {
	s, st := newTestService(nil)
	got, err := s.CreateShared(context.Background(), nutrition.Food{Name: "Egg", Form: nutrition.FormSolid})
	if err != nil {
		t.Fatal(err)
	}
	if st.calls[0] != "InsertShared" || got.Source != "llm" {
		t.Errorf("calls %v source %q, want InsertShared with source llm", st.calls, got.Source)
	}
}

func TestCreateShared_DropsNonPositiveSizes(t *testing.T) {
	s, _ := newTestService(nil)
	zero, neg := 0.0, -5.0
	got, err := s.CreateShared(context.Background(), nutrition.Food{Name: "Rice", Form: nutrition.FormSolid, PieceSize: &zero, ServingSize: &neg})
	if err != nil {
		t.Fatal(err)
	}
	if got.PieceSize != nil || got.ServingSize != nil {
		t.Errorf("sizes = %v/%v, want nil (DB requires > 0)", got.PieceSize, got.ServingSize)
	}
}

func TestCreateShared_RejectsNegativeNutrient(t *testing.T) {
	s, st := newTestService(nil)
	_, err := s.CreateShared(context.Background(), nutrition.Food{Name: "Chicken Breast", Calories: -10})
	if !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
	if len(st.calls) != 0 {
		t.Errorf("nothing should be written, got %v", st.calls)
	}
}

func TestCreateShared_RejectsEmptyName(t *testing.T) {
	s, _ := newTestService(nil)
	if _, err := s.CreateShared(context.Background(), nutrition.Food{Name: "  "}); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
}

func TestCreateShared_NonProviderSourceBecomesLLM(t *testing.T) {
	s, _ := newTestService(nil)
	got, err := s.CreateShared(context.Background(), nutrition.Food{Name: "Egg", Source: "user"})
	if err != nil {
		t.Fatal(err)
	}
	if got.Source != "llm" {
		t.Errorf("source = %q, want llm (shared foods only come from providers)", got.Source)
	}
}

func TestSaveValues_DraftZeroPieceSizeDropped(t *testing.T) {
	s, st := newTestService(nil)
	zero := 0.0
	req := labelReq()
	req.Draft = &nutrition.Food{Name: "Rice", PieceSize: &zero}
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if st.last.PieceSize != nil {
		t.Errorf("piece size = %v, want nil", *st.last.PieceSize)
	}
}

type fakeProvider struct{ result *ExternalResult }

func (p fakeProvider) Lookup(context.Context, string) (*ExternalResult, error) { return p.result, nil }

func TestFetchExternal_DropsZeroSizes(t *testing.T) {
	zero := 0.0
	s := &Service{providers: []ExternalLookup{fakeProvider{&ExternalResult{Name: "Rice", Form: "solid", PieceSize: &zero, ServingSize: &zero, Source: "llm"}}}}
	draft := s.FetchExternal(context.Background(), "rice", "")
	if draft == nil {
		t.Fatal("expected a draft")
	}
	if draft.PieceSize != nil || draft.ServingSize != nil {
		t.Errorf("sizes = %v/%v, want nil", draft.PieceSize, draft.ServingSize)
	}
}

func TestFetchExternal_CarriesLookupSource(t *testing.T) {
	url := "https://tljus.com/menus/breads/croque-monsieur"
	s := &Service{providers: []ExternalLookup{fakeProvider{&ExternalResult{Name: "Croque Monsieur", Form: "solid", Source: "llm", LookupSource: &url}}}}
	draft := s.FetchExternal(context.Background(), "croque monsieur", "Tous les Jours")
	if draft == nil || draft.LookupSource == nil || *draft.LookupSource != url {
		t.Fatalf("lookup source = %v, want %s", draft, url)
	}
}

// fakeSyncer records the recipe syncs the service asks for.
type fakeSyncer struct{ calls []string }

func (f *fakeSyncer) SyncForFood(_ context.Context, userID, foodID int) error {
	f.calls = append(f.calls, fmt.Sprintf("SyncForFood(%d,%d)", userID, foodID))
	return nil
}
func (f *fakeSyncer) Repoint(_ context.Context, userID, from, to int) error {
	f.calls = append(f.calls, fmt.Sprintf("Repoint(%d,%d,%d)", userID, from, to))
	return nil
}

func withSyncer(s *Service) *fakeSyncer {
	sy := &fakeSyncer{}
	s.SetRecipeSyncer(sy)
	return sy
}

func TestSaveValues_RejectsRecipeFood(t *testing.T) {
	s, st := newTestService(map[int]nutrition.Food{9: {ID: 9, Name: "Chicken rice bowl", OwnerUserID: intp(1), IsRecipe: true}})
	req := labelReq()
	req.BaseFoodID = intp(9)
	if _, err := s.SaveValues(context.Background(), 1, req); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
	if len(st.calls) != 0 {
		t.Errorf("no writes expected, got %v", st.calls)
	}
}

func TestSaveValues_CopyRepointsRecipes(t *testing.T) {
	s, _ := newTestService(map[int]nutrition.Food{5: {ID: 5, Name: "Rice"}})
	sy := withSyncer(s)
	req := labelReq()
	req.BaseFoodID = intp(5)
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if len(sy.calls) != 1 || sy.calls[0] != "Repoint(1,5,101)" {
		t.Errorf("syncer calls = %v, want Repoint(1,5,101)", sy.calls)
	}
}

func TestSaveValues_OwnedFoodSyncsRecipesAndCookedVersionRecipes(t *testing.T) {
	s, st := newTestService(map[int]nutrition.Food{9: {ID: 9, Name: "Ground Chicken", OwnerUserID: intp(1)}})
	st.cooked = map[int]nutrition.Food{9: {ID: 60}}
	sy := withSyncer(s)
	req := labelReq()
	req.BaseFoodID = intp(9)
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	want := []string{"SyncForFood(1,9)", "SyncForFood(1,60)"}
	if fmt.Sprint(sy.calls) != fmt.Sprint(want) {
		t.Errorf("syncer calls = %v, want %v", sy.calls, want)
	}
}

func TestSetCookedYield_SyncsRecipesUsingCookedVersion(t *testing.T) {
	s, _ := newTestService(nil)
	sy := withSyncer(s)
	if _, err := s.SetCookedYield(context.Background(), 1, 60, 0.8); err != nil {
		t.Fatal(err)
	}
	if len(sy.calls) != 1 || sy.calls[0] != "SyncForFood(1,60)" {
		t.Errorf("syncer calls = %v, want SyncForFood(1,60)", sy.calls)
	}
}

func TestSaveLabelFood_SyncsRecipes(t *testing.T) {
	s, st := newTestService(nil)
	st.cooked = map[int]nutrition.Food{102: {ID: 61}}
	sy := withSyncer(s)
	if _, err := s.SaveLabelFood(context.Background(), 1, nutrition.Food{Name: "Ground Chicken", Form: nutrition.FormSolid}); err != nil {
		t.Fatal(err)
	}
	want := []string{"SyncForFood(1,102)", "SyncForFood(1,61)"}
	if fmt.Sprint(sy.calls) != fmt.Sprint(want) {
		t.Errorf("syncer calls = %v, want %v", sy.calls, want)
	}
}

func brandedDraft() nutrition.Food {
	b := "Kirkland"
	return nutrition.Food{Name: "Ground Chicken", Brand: &b, Form: nutrition.FormSolid, Calories: 140, Source: "fatsecret"}
}

func TestCreateSharedFromUser_UserValuesGetSourceUser(t *testing.T) {
	s, st := newTestService(nil)
	got, err := s.CreateSharedFromUser(context.Background(), 1, brandedDraft(), true)
	if err != nil {
		t.Fatal(err)
	}
	if len(st.calls) != 1 || st.calls[0] != "InsertSharedFromUser" || got.Source != "user" || got.OwnerUserID != nil {
		t.Errorf("calls %v food %+v, want one shared insert with source user", st.calls, got)
	}
}

func TestCreateSharedFromUser_UneditedKeepsProviderSource(t *testing.T) {
	s, _ := newTestService(nil)
	got, err := s.CreateSharedFromUser(context.Background(), 1, brandedDraft(), false)
	if err != nil {
		t.Fatal(err)
	}
	if got.Source != "fatsecret" {
		t.Errorf("source = %q, want fatsecret", got.Source)
	}
}

func TestCreateSharedFromUser_ExistingGlobalGetsPersonalCopyOfEdits(t *testing.T) {
	s, st := newTestService(nil)
	st.sharedExists = true
	got, err := s.CreateSharedFromUser(context.Background(), 1, brandedDraft(), true)
	if err != nil {
		t.Fatal(err)
	}
	if len(st.calls) < 2 || st.calls[1] != "UpsertCopy" || got.ID != 101 {
		t.Fatalf("calls %v food %+v, want the user's copy (global food unchanged)", st.calls, got)
	}
	if st.last.Per100.Calories != 140 {
		t.Errorf("copy calories = %v, want 140", st.last.Per100.Calories)
	}
}

func TestCreateSharedFromUser_RejectsMissingBrand(t *testing.T) {
	s, _ := newTestService(nil)
	d := brandedDraft()
	d.Brand = nil
	if _, err := s.CreateSharedFromUser(context.Background(), 1, d, true); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
}

func TestCreateSharedFromUser_CopyRepointsAndSyncs(t *testing.T) {
	s, st := newTestService(nil)
	st.sharedExists = true
	st.cooked = map[int]nutrition.Food{101: {ID: 61}}
	sy := withSyncer(s)
	if _, err := s.CreateSharedFromUser(context.Background(), 1, brandedDraft(), true); err != nil {
		t.Fatal(err)
	}
	if fmt.Sprint(st.calls) != "[InsertSharedFromUser UpsertCopy SyncCookedVersion]" {
		t.Errorf("store calls = %v, want the copy's cooked version synced", st.calls)
	}
	want := []string{"Repoint(1,100,101)", "SyncForFood(1,61)"}
	if fmt.Sprint(sy.calls) != fmt.Sprint(want) {
		t.Errorf("syncer calls = %v, want %v", sy.calls, want)
	}
}
