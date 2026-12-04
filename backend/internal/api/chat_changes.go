package api

import (
	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/meals"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// splitChanges separates an edit message's changes into edits the app
// applies to existing rows (update/remove whose ref is really on the card)
// and new foods the matcher has to look up. Changes against refs the model
// made up are dropped.
func splitChanges(changes []ai.MealChange, current []ai.CurrentItem) (edits []ai.MealChange, adds []meals.ItemRequest) {
	known := make(map[string]bool, len(current))
	for _, c := range current {
		known[c.Ref] = true
	}
	for _, ch := range changes {
		switch ch.Op {
		case "add":
			adds = append(adds, toItemRequest(ch.ParsedItem))
		case "update", "remove":
			if known[ch.Ref] {
				if ch.Unit != "" {
					ch.Unit = nutrition.NormalizeUnit(ch.Unit)
				}
				edits = append(edits, ch)
			}
		}
	}
	return edits, adds
}

func toItemRequest(p ai.ParsedItem) meals.ItemRequest {
	return meals.ItemRequest{FoodName: p.Name, Quantity: p.Quantity, Unit: nutrition.NormalizeUnit(p.Unit), Preparation: p.Preparation, Brand: p.Brand, EstimatedGrams: p.VolumeInG}
}
