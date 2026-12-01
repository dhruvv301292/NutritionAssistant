package ai

import (
	"errors"
	"testing"
)

const matchaLabelJSON = `{"found":true,"name":"Matcha Langue de Chat","brand":"Malebranche","form":"solid",
"basis":"piece","basis_size":12,"basis_size_estimated":true,"calories":64,"protein":0.7,"carbs":6.9,"fat":3.7,
"fiber":null,"sodium_mg":null,"salt_g":0.03,"pieces_per_pack":3,"pack_size":null,
"amount_quantity":2,"amount_unit":"count"}`

func TestDecodeLabel_Matcha(t *testing.T) {
	l, err := decodeLabel([]byte(matchaLabelJSON))
	if err != nil {
		t.Fatal(err)
	}
	if l.Name != "Matcha Langue de Chat" || l.Basis != "piece" || l.Calories != 64 || l.AmountUnit != "count" || l.AmountQuantity != 2 {
		t.Errorf("label = %+v", l)
	}
	if l.SaltG == nil || *l.SaltG != 0.03 || l.Fiber != nil || l.SodiumMg != nil {
		t.Errorf("salt/fiber/sodium: %v %v %v", l.SaltG, l.Fiber, l.SodiumMg)
	}
	if l.BasisSize == nil || *l.BasisSize != 12 || !l.BasisSizeEstimated || l.Brand == nil || *l.Brand != "Malebranche" {
		t.Errorf("size/brand: %+v", l)
	}
}

func TestDecodeLabel_NotFound(t *testing.T) {
	if _, err := decodeLabel([]byte(`{"found":false}`)); !errors.Is(err, ErrNoLabel) {
		t.Fatalf("err = %v", err)
	}
}

func TestDecodeLabel_BadBasis(t *testing.T) {
	bad := []byte(`{"found":true,"name":"x","form":"solid","basis":"slice","calories":1,"amount_quantity":1,"amount_unit":"count"}`)
	if _, err := decodeLabel(bad); err == nil {
		t.Fatal("want error")
	}
}
