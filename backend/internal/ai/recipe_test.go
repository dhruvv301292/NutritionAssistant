package ai

import "testing"

func TestDecodeParsedRecipe_LabelIndexes(t *testing.T) {
	in := []byte(`{"title":"Protein Bowl","form":"solid","items":[
		{"name":"whey","quantity":30,"unit":"g","label_index":0},
		{"name":"yogurt","quantity":200,"unit":"g","label_index":0},
		{"name":"bar","quantity":1,"unit":"count","label_index":2},
		{"name":"oats","quantity":50,"unit":"g","label_index":1}]}`)
	got, err := decodeParsedRecipe(in, 2)
	if err != nil {
		t.Fatal(err)
	}
	if got.Items[0].LabelIndex == nil || *got.Items[0].LabelIndex != 0 {
		t.Errorf("first use of index 0 should be kept: %+v", got.Items[0])
	}
	if got.Items[1].LabelIndex != nil {
		t.Errorf("duplicate index should be dropped: %+v", got.Items[1])
	}
	if got.Items[2].LabelIndex != nil {
		t.Errorf("out-of-range index should be dropped: %+v", got.Items[2])
	}
	if got.Items[3].LabelIndex == nil || *got.Items[3].LabelIndex != 1 {
		t.Errorf("index 1 should be kept: %+v", got.Items[3])
	}
}

func TestDecodeParsedRecipe_FormDefaultsSolid(t *testing.T) {
	got, err := decodeParsedRecipe([]byte(`{"title":"x","items":[{"name":"egg","quantity":2,"unit":"count"}]}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	if got.Form != "solid" {
		t.Errorf("form = %q, want solid", got.Form)
	}
}

func TestDecodeParsedRecipe_RejectsBatchUnit(t *testing.T) {
	_, err := decodeParsedRecipe([]byte(`{"form":"solid","items":[{"name":"soup","quantity":1,"unit":"batch"}]}`), 0)
	if err == nil {
		t.Fatal("want error for batch unit")
	}
}

func TestDecodeParsedRecipe_CookedWeight(t *testing.T) {
	got, err := decodeParsedRecipe([]byte(`{"title":"x","form":"solid","items":[],"cooked_weight":{"quantity":1.2,"unit":"kg"}}`), 0)
	if err != nil {
		t.Fatal(err)
	}
	if got.CookedWeight == nil || got.CookedWeight.Quantity != 1.2 || got.CookedWeight.Unit != "kg" {
		t.Errorf("cooked weight = %+v", got.CookedWeight)
	}
	for _, bad := range []string{`{"quantity":0,"unit":"g"}`, `{"quantity":500,"unit":"cup"}`, `null`} {
		got, err := decodeParsedRecipe([]byte(`{"title":"x","form":"solid","items":[],"cooked_weight":`+bad+`}`), 0)
		if err != nil {
			t.Fatal(err)
		}
		if got.CookedWeight != nil {
			t.Errorf("%s should be dropped, got %+v", bad, got.CookedWeight)
		}
	}
}
