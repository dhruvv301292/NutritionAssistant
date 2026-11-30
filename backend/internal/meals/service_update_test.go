package meals

import (
	"errors"
	"testing"
)

func TestValidateUpdate(t *testing.T) {
	valid := UpdateRequest{Slot: "lunch", Items: []ItemUpdate{{ID: 1, Quantity: 150}, {ID: 2, Quantity: 1}}}

	cases := []struct {
		name string
		req  UpdateRequest
		want error
	}{
		{"valid", valid, nil},
		{"unknown slot", UpdateRequest{Slot: "brunch", Items: valid.Items}, ErrInvalidSlot},
		{"no items", UpdateRequest{Slot: "lunch"}, ErrNoItems},
		{"zero quantity", UpdateRequest{Slot: "lunch", Items: []ItemUpdate{{ID: 1, Quantity: 0}}}, ErrInvalidQuantity},
		{"negative quantity", UpdateRequest{Slot: "lunch", Items: []ItemUpdate{{ID: 1, Quantity: -5}}}, ErrInvalidQuantity},
		{"duplicate item", UpdateRequest{Slot: "lunch", Items: []ItemUpdate{{ID: 1, Quantity: 1}, {ID: 1, Quantity: 2}}}, ErrDuplicateItem},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := validateUpdate(tc.req); !errors.Is(got, tc.want) {
				t.Fatalf("validateUpdate() = %v, want %v", got, tc.want)
			}
		})
	}
}
