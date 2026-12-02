package meals

import "context"

// Suggestions start once the user has logged on this many different days.
const SuggestionMinDays = 3

// SuggestionsPerSlot caps how many usual foods are offered per slot.
const SuggestionsPerSlot = 6

// Suggestions returns the user's most-logged foods for each slot, each with
// the amount they used last time. Foods that can no longer be loaded (e.g.
// deleted) are skipped.
func (s *Service) Suggestions(ctx context.Context, userID, tzOffsetMinutes int) (SuggestionsResponse, error) {
	resp := SuggestionsResponse{Slots: map[string][]Suggestion{}}
	for slot := range ValidSlots {
		resp.Slots[slot] = []Suggestion{}
	}
	days, rows, err := s.repo.SuggestionCounts(ctx, userID, tzOffsetMinutes)
	if err != nil {
		return resp, err
	}
	if days < SuggestionMinDays {
		return resp, nil
	}
	resp.Eligible = true
	for _, r := range rows {
		if _, ok := resp.Slots[r.Slot]; !ok || len(resp.Slots[r.Slot]) >= SuggestionsPerSlot {
			continue
		}
		food, err := s.foodService.GetByID(ctx, r.FoodID)
		if err != nil {
			continue
		}
		// The food's current unit: the logged one can be stale (copy remap,
		// relabelled food).
		resp.Slots[r.Slot] = append(resp.Slots[r.Slot], Suggestion{Food: food, Quantity: r.Quantity, Unit: food.Unit})
	}
	return resp, nil
}
