package meals

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

type fakeMealStore struct {
	saved    *[]LogItem
	loggedAt *time.Time
	logs     []Log // returned by ListByUserAndDateRange
}

func (f *fakeMealStore) Save(_ context.Context, userID int, slot string, _ *string, items []LogItem, loggedAt *time.Time) (Log, error) {
	*f.saved = items
	f.loggedAt = loggedAt
	return Log{ID: 1, UserID: userID, Slot: slot, Items: items, Backdated: loggedAt != nil}, nil
}
func (f *fakeMealStore) ListByUserAndDateRange(context.Context, int, string, string) ([]Log, error) {
	return f.logs, nil
}
func (f *fakeMealStore) Delete(context.Context, int, int) error                 { return nil }
func (f *fakeMealStore) FirstLogDay(context.Context, int, int) (*string, error) { return nil, nil }
func (f *fakeMealStore) SuggestionCounts(context.Context, int, int) (int, []SuggestionRow, error) {
	return 0, nil, nil
}
func (f *fakeMealStore) Update(context.Context, int, int, string, []ItemUpdate) error {
	return nil
}

type fakeFoods struct {
	byID          map[int]nutrition.Food
	createdShared []nutrition.Food
	// copies[user][food] is that user's corrected copy of the food.
	copies map[int]map[int]nutrition.Food
}

func (f *fakeFoods) GetForUser(ctx context.Context, userID, id int) (nutrition.Food, error) {
	if c, ok := f.copies[userID][id]; ok {
		return c, nil
	}
	return f.GetByID(ctx, id)
}

func (f *fakeFoods) GetByID(_ context.Context, id int) (nutrition.Food, error) {
	food, ok := f.byID[id]
	if !ok {
		return nutrition.Food{}, foods.ErrNotFound
	}
	return food, nil
}
func (f *fakeFoods) CreateShared(_ context.Context, draft nutrition.Food) (nutrition.Food, error) {
	f.createdShared = append(f.createdShared, draft)
	draft.ID = 50
	draft.Unit = nutrition.UnitForForm(draft.Form)
	return draft, nil
}

func newSaveService(byID map[int]nutrition.Food) (*Service, *fakeFoods, *[]LogItem) {
	saved := &[]LogItem{}
	ff := &fakeFoods{byID: byID}
	return &Service{repo: &fakeMealStore{saved: saved}, foodService: ff}, ff, saved
}

func ip(v int) *int { return &v }

func TestSave_DraftBecomesSharedFood(t *testing.T) {
	s, ff, saved := newSaveService(nil)
	draft := &nutrition.Food{Name: "Diet Coke", Form: nutrition.FormLiquid, Source: "llm"}
	_, err := s.Save(context.Background(), 1, SaveRequest{Slot: "lunch", Items: []SaveItem{{Draft: draft, Quantity: 330}}})
	if err != nil {
		t.Fatal(err)
	}
	if len(ff.createdShared) != 1 {
		t.Fatalf("CreateShared calls = %d, want 1", len(ff.createdShared))
	}
	if len(*saved) != 1 || (*saved)[0].FoodID != 50 || (*saved)[0].Unit != "ml" || (*saved)[0].Quantity != 330 {
		t.Errorf("saved items = %+v, want food 50, 330 ml", *saved)
	}
}

func TestSave_ExistingFoodUsesID(t *testing.T) {
	s, ff, saved := newSaveService(map[int]nutrition.Food{7: {ID: 7, Name: "Egg", Unit: "g"}})
	_, err := s.Save(context.Background(), 1, SaveRequest{Slot: "breakfast", Items: []SaveItem{{FoodID: ip(7), Quantity: 100}}})
	if err != nil {
		t.Fatal(err)
	}
	if len(ff.createdShared) != 0 {
		t.Error("existing food must not create a shared food")
	}
	if (*saved)[0].FoodID != 7 || (*saved)[0].Unit != "g" {
		t.Errorf("saved %+v, want food 7 in g", (*saved)[0])
	}
}

func TestSave_OwnFoodAllowed(t *testing.T) {
	s, _, saved := newSaveService(map[int]nutrition.Food{8: {ID: 8, Unit: "g", OwnerUserID: ip(1)}})
	if _, err := s.Save(context.Background(), 1, SaveRequest{Slot: "dinner", Items: []SaveItem{{FoodID: ip(8), Quantity: 50}}}); err != nil {
		t.Fatal(err)
	}
	if len(*saved) != 1 {
		t.Error("own food should be saved")
	}
}

func TestSave_RejectsForeignFood(t *testing.T) {
	s, _, saved := newSaveService(map[int]nutrition.Food{9: {ID: 9, Unit: "g", OwnerUserID: ip(2)}})
	_, err := s.Save(context.Background(), 1, SaveRequest{Slot: "lunch", Items: []SaveItem{{FoodID: ip(9), Quantity: 100}}})
	if !errors.Is(err, foods.ErrFoodNotVisible) {
		t.Errorf("err = %v, want ErrFoodNotVisible", err)
	}
	if len(*saved) != 0 {
		t.Error("nothing should be saved")
	}
}

func TestSave_RejectsZeroQuantity(t *testing.T) {
	s, _, _ := newSaveService(map[int]nutrition.Food{7: {ID: 7, Unit: "g"}})
	_, err := s.Save(context.Background(), 1, SaveRequest{Slot: "lunch", Items: []SaveItem{{FoodID: ip(7), Quantity: 0}}})
	if !errors.Is(err, ErrInvalidQuantity) {
		t.Errorf("err = %v, want ErrInvalidQuantity", err)
	}
}

func TestSave_RejectsItemWithBothIDAndDraft(t *testing.T) {
	s, _, _ := newSaveService(map[int]nutrition.Food{7: {ID: 7, Unit: "g"}})
	_, err := s.Save(context.Background(), 1, SaveRequest{Slot: "lunch",
		Items: []SaveItem{{FoodID: ip(7), Draft: &nutrition.Food{Name: "x"}, Quantity: 1}}})
	if !errors.Is(err, ErrInvalidItem) {
		t.Errorf("err = %v, want ErrInvalidItem", err)
	}
}

func TestSave_RejectsBadSlotAndEmpty(t *testing.T) {
	s, _, _ := newSaveService(nil)
	if _, err := s.Save(context.Background(), 1, SaveRequest{Slot: "brunch", Items: []SaveItem{{FoodID: ip(7), Quantity: 1}}}); !errors.Is(err, ErrInvalidSlot) {
		t.Errorf("err = %v, want ErrInvalidSlot", err)
	}
	if _, err := s.Save(context.Background(), 1, SaveRequest{Slot: "lunch"}); !errors.Is(err, ErrNoItems) {
		t.Errorf("err = %v, want ErrNoItems", err)
	}
}

func backdatedService() (*Service, *fakeMealStore) {
	saved := &[]LogItem{}
	store := &fakeMealStore{saved: saved}
	ff := &fakeFoods{byID: map[int]nutrition.Food{7: {ID: 7, Unit: nutrition.UnitG}}}
	return &Service{repo: store, foodService: ff}, store
}

func TestSave_BackdatedPassesLoggedAt(t *testing.T) {
	svc, store := backdatedService()
	at := time.Now().Add(-48 * time.Hour)
	log, err := svc.Save(context.Background(), 1, SaveRequest{Slot: "lunch", Items: []SaveItem{{FoodID: ip(7), Quantity: 100}}, LoggedAt: &at})
	if err != nil {
		t.Fatal(err)
	}
	if store.loggedAt == nil || !store.loggedAt.Equal(at) || !log.Backdated {
		t.Fatalf("loggedAt=%v backdated=%v", store.loggedAt, log.Backdated)
	}
}

func TestSave_RejectsFutureLoggedAt(t *testing.T) {
	svc, _ := backdatedService()
	at := time.Now().Add(time.Hour)
	_, err := svc.Save(context.Background(), 1, SaveRequest{Slot: "lunch", Items: []SaveItem{{FoodID: ip(7), Quantity: 100}}, LoggedAt: &at})
	if !errors.Is(err, ErrInvalidLoggedAt) {
		t.Fatalf("err = %v", err)
	}
}

func TestSave_NoLoggedAtIsNow(t *testing.T) {
	svc, store := backdatedService()
	if _, err := svc.Save(context.Background(), 1, SaveRequest{Slot: "lunch", Items: []SaveItem{{FoodID: ip(7), Quantity: 100}}}); err != nil {
		t.Fatal(err)
	}
	if store.loggedAt != nil {
		t.Fatalf("loggedAt = %v, want nil", store.loggedAt)
	}
}
