package foods

import (
	"context"
	"errors"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

type fakeEstimator struct {
	value float64
	err   error
	calls int
}

func (e *fakeEstimator) EstimateCookedYield(context.Context, string) (float64, error) {
	e.calls++
	return e.value, e.err
}

func TestDefaultCookedYield(t *testing.T) {
	cases := map[string]float64{"Ground Chicken": 0.75, "Kirkland Lean Ground Chicken": 0.75, "Jasmine Rice": 3.0, "rice": 3.0}
	for name, want := range cases {
		if got, ok := DefaultCookedYield(name); !ok || got != want {
			t.Errorf("DefaultCookedYield(%q) = %v,%v, want %v", name, got, ok, want)
		}
	}
	for _, name := range []string{"Licorice", "Chicken Breast"} {
		if _, ok := DefaultCookedYield(name); ok {
			t.Errorf("DefaultCookedYield(%q) should have no default", name)
		}
	}
}

func ownRaw(name string) nutrition.Food {
	return nutrition.Food{ID: 10, Name: name, OwnerUserID: intp(1), Form: nutrition.FormSolid, Unit: nutrition.UnitG}
}

func TestCookedVersion_UsesDefaultBeforeEstimator(t *testing.T) {
	s, st := newTestService(nil)
	est := &fakeEstimator{value: 2}
	s.SetYieldEstimator(est)
	if _, err := s.CookedVersion(context.Background(), 1, ownRaw("Jasmine Rice")); err != nil {
		t.Fatal(err)
	}
	if est.calls != 0 || st.lastYield != 3.0 {
		t.Errorf("estimator calls %d yield %v, want 0 calls and 3.0", est.calls, st.lastYield)
	}
}

func TestCookedVersion_EstimatorOutOfRangeIsNoYield(t *testing.T) {
	s, st := newTestService(nil)
	s.SetYieldEstimator(&fakeEstimator{value: 7})
	if _, err := s.CookedVersion(context.Background(), 1, ownRaw("Salmon")); !errors.Is(err, ErrNoYield) {
		t.Errorf("err = %v, want ErrNoYield", err)
	}
	if len(st.calls) != 0 {
		t.Errorf("no writes expected, got %v", st.calls)
	}
}

func TestCookedVersion_ExistingLinkReused(t *testing.T) {
	s, st := newTestService(nil)
	st.cooked = map[int]nutrition.Food{10: {ID: 50}}
	est := &fakeEstimator{value: 0.8}
	s.SetYieldEstimator(est)
	got, err := s.CookedVersion(context.Background(), 1, ownRaw("Salmon"))
	if err != nil {
		t.Fatal(err)
	}
	if got.ID != 50 || len(st.calls) != 0 || est.calls != 0 {
		t.Errorf("got %d calls %v estimator %d, want 50, no writes, no estimator", got.ID, st.calls, est.calls)
	}
}

func TestSaveValues_CookedVersionRejected(t *testing.T) {
	s, _ := newTestService(map[int]nutrition.Food{
		11: {ID: 11, OwnerUserID: intp(1), CookedFromFoodID: intp(10), CookedYield: fp(0.75)},
	})
	req := labelReq()
	req.BaseFoodID = intp(11)
	if _, err := s.SaveValues(context.Background(), 1, req); !errors.Is(err, ErrInvalidValues) {
		t.Errorf("err = %v, want ErrInvalidValues", err)
	}
}

func TestSaveValues_SyncsCookedVersion(t *testing.T) {
	s, st := newTestService(map[int]nutrition.Food{9: {ID: 9, OwnerUserID: intp(1)}})
	req := labelReq()
	req.BaseFoodID = intp(9)
	if _, err := s.SaveValues(context.Background(), 1, req); err != nil {
		t.Fatal(err)
	}
	if len(st.calls) != 2 || st.calls[0] != "UpdateOwned" || st.calls[1] != "SyncCookedVersion" {
		t.Errorf("calls = %v, want UpdateOwned then SyncCookedVersion", st.calls)
	}
}

func TestSetCookedYield_RejectsOutOfRange(t *testing.T) {
	s, st := newTestService(nil)
	for _, y := range []float64{0, -1, 5.5} {
		if _, err := s.SetCookedYield(context.Background(), 1, 11, y); !errors.Is(err, ErrInvalidValues) {
			t.Errorf("yield %v: err = %v, want ErrInvalidValues", y, err)
		}
	}
	if len(st.calls) != 0 {
		t.Errorf("no writes expected, got %v", st.calls)
	}
}

func fp(v float64) *float64 { return &v }

func TestGetVisible_HidesOtherUsersFood(t *testing.T) {
	s, _ := newTestService(map[int]nutrition.Food{
		5:  {ID: 5},
		9:  {ID: 9, OwnerUserID: intp(2)},
		11: {ID: 11, OwnerUserID: intp(1)},
	})
	ctx := context.Background()
	if f, err := s.GetVisible(ctx, 1, 5); err != nil || f.ID != 5 {
		t.Errorf("shared: %+v %v", f, err)
	}
	if f, err := s.GetVisible(ctx, 1, 11); err != nil || f.ID != 11 {
		t.Errorf("own: %+v %v", f, err)
	}
	if _, err := s.GetVisible(ctx, 1, 9); !errors.Is(err, ErrNotFound) {
		t.Errorf("other user's food: err = %v, want ErrNotFound", err)
	}
}

func TestSaveLabelFood_SavesUserOnlyAndSyncs(t *testing.T) {
	s, st := newTestService(nil)
	serving := 112.0
	draft := nutrition.Food{Name: "Ground Chicken", Form: nutrition.FormSolid, ServingSize: &serving, Calories: 142.86, Sodium: 93.75}
	if _, err := s.SaveLabelFood(context.Background(), 1, draft); err != nil {
		t.Fatal(err)
	}
	if len(st.calls) != 2 || st.calls[0] != "InsertUserOnly" || st.calls[1] != "SyncCookedVersion" {
		t.Fatalf("calls = %v, want InsertUserOnly then SyncCookedVersion", st.calls)
	}
	if st.last.Per100.Calories != 142.86 || st.last.Per100.Sodium != 93.75 || st.last.ServingSize == nil || *st.last.ServingSize != 112 {
		t.Errorf("saved values %+v", st.last)
	}
}
