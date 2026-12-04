package ai

import (
	"encoding/json"
	"testing"
)

func TestConsultedURLs_SearchAndFetch(t *testing.T) {
	blocks := []json.RawMessage{
		json.RawMessage(`{"type":"text","text":"hi"}`),
		json.RawMessage(`{"type":"web_search_tool_result","content":[{"type":"web_search_result","url":"https://a.com/x"},{"type":"web_search_result","url":"https://tljus.com/menus/breads/croque-monsieur"}]}`),
		json.RawMessage(`{"type":"web_search_tool_result","content":{"type":"web_search_tool_result_error","error_code":"too_many_requests"}}`),
		json.RawMessage(`{"type":"web_fetch_tool_result","content":{"type":"web_fetch_result","url":"https://www.chick-fil-a.com/menu/entrees/spicy"}}`),
	}
	got := consultedURLs(blocks)
	for _, u := range []string{"https://a.com/x", "https://tljus.com/menus/breads/croque-monsieur", "https://www.chick-fil-a.com/menu/entrees/spicy"} {
		if !got[u] {
			t.Errorf("missing %s in %v", u, got)
		}
	}
	if len(got) != 3 {
		t.Errorf("got %v, want 3 urls", got)
	}
}

func TestVerifiedSource(t *testing.T) {
	seen := map[string]bool{"https://tljus.com/menus/breads/croque-monsieur": true}
	ok := "https://tljus.com/menus/breads/croque-monsieur"
	if got := verifiedSource(&ok, seen); got == nil || *got != ok {
		t.Errorf("seen url: got %v", got)
	}
	// Trailing slash or fragment differences still count as the same page.
	slash := ok + "/#nutrition"
	if got := verifiedSource(&slash, seen); got == nil || *got != slash {
		t.Errorf("slash/fragment: got %v", got)
	}
	made := "https://tljus.com/nutrition"
	if got := verifiedSource(&made, seen); got != nil {
		t.Errorf("unseen url must be dropped, got %q", *got)
	}
	empty := " "
	if verifiedSource(&empty, seen) != nil || verifiedSource(nil, seen) != nil {
		t.Error("empty/nil must be nil")
	}
}
