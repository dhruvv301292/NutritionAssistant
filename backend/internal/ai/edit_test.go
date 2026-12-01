package ai

import "testing"

func TestDecodeMealChanges_AllOps(t *testing.T) {
	in := []byte(`{"changes":[
		{"op":"add","name":"cookie","quantity":1,"unit":"count"},
		{"op":"update","ref":"r1","quantity":425,"unit":"g"},
		{"op":"remove","ref":"r2"}]}`)
	got, err := decodeMealChanges(in)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 {
		t.Fatalf("want 3 changes, got %d: %+v", len(got), got)
	}
	if got[0].Op != "add" || got[0].Name != "cookie" || got[0].Quantity != 1 || got[0].Unit != "count" {
		t.Errorf("add: %+v", got[0])
	}
	if got[1].Op != "update" || got[1].Ref != "r1" || got[1].Quantity != 425 || got[1].Unit != "g" {
		t.Errorf("update: %+v", got[1])
	}
	if got[2].Op != "remove" || got[2].Ref != "r2" {
		t.Errorf("remove: %+v", got[2])
	}
}

func TestDecodeMealChanges_DropsInvalid(t *testing.T) {
	in := []byte(`{"changes":[
		{"op":"rename","ref":"r1"},
		{"op":"update","quantity":2,"unit":"g"},
		{"op":"remove"},
		{"op":"add","name":"","quantity":1,"unit":"g"},
		{"op":"update","ref":"r1","quantity":0,"unit":"g"}]}`)
	got, err := decodeMealChanges(in)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Fatalf("want no changes, got %+v", got)
	}
}

func TestDecodeMealChanges_BadJSON(t *testing.T) {
	if _, err := decodeMealChanges([]byte("{")); err == nil {
		t.Fatal("want error")
	}
}
