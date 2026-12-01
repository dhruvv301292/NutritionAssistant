package api

import (
	"reflect"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/meals"
)

func TestSplitChanges_KeepsKnownRefsAndConvertsAdds(t *testing.T) {
	current := []ai.CurrentItem{{Ref: "r1"}, {Ref: "r2"}}
	changes := []ai.MealChange{
		{Op: "update", Ref: "r1", ParsedItem: ai.ParsedItem{Quantity: 425, Unit: "g"}},
		{Op: "remove", Ref: "r2"},
		{Op: "add", ParsedItem: ai.ParsedItem{Name: "cookie", Quantity: 1, Unit: "count"}},
	}
	edits, adds := splitChanges(changes, current)
	if !reflect.DeepEqual(edits, changes[:2]) {
		t.Errorf("edits = %+v", edits)
	}
	want := []meals.ItemRequest{{FoodName: "cookie", Quantity: 1, Unit: "count"}}
	if !reflect.DeepEqual(adds, want) {
		t.Errorf("adds = %+v", adds)
	}
}

func TestSplitChanges_DropsUnknownRefs(t *testing.T) {
	edits, adds := splitChanges([]ai.MealChange{{Op: "update", Ref: "r9", ParsedItem: ai.ParsedItem{Quantity: 2, Unit: "g"}}}, []ai.CurrentItem{{Ref: "r1"}})
	if len(edits) != 0 || len(adds) != 0 {
		t.Errorf("want nothing, got edits=%+v adds=%+v", edits, adds)
	}
}
