package ai

import (
	"encoding/json"
	"strings"

	"github.com/anthropics/anthropic-sdk-go"
)

// rawBlocks returns each content block's JSON as the API sent it.
func rawBlocks(message *anthropic.Message) []json.RawMessage {
	out := make([]json.RawMessage, 0, len(message.Content))
	for _, b := range message.Content {
		out = append(out, json.RawMessage(b.RawJSON()))
	}
	return out
}

// consultedURLs lists every page a response's web_search results or
// web_fetch calls actually returned, so a source URL the model reports can
// be checked against what it really saw.
func consultedURLs(blocks []json.RawMessage) map[string]bool {
	seen := map[string]bool{}
	for _, raw := range blocks {
		var b struct {
			Type    string          `json:"type"`
			Content json.RawMessage `json:"content"`
		}
		if json.Unmarshal(raw, &b) != nil {
			continue
		}
		switch b.Type {
		case "web_search_tool_result":
			var results []struct {
				URL string `json:"url"`
			}
			if json.Unmarshal(b.Content, &results) == nil {
				for _, r := range results {
					if r.URL != "" {
						seen[r.URL] = true
					}
				}
			}
		case "web_fetch_tool_result":
			var fetched struct {
				URL string `json:"url"`
			}
			if json.Unmarshal(b.Content, &fetched) == nil && fetched.URL != "" {
				seen[fetched.URL] = true
			}
		}
	}
	return seen
}

// verifiedSource keeps the model's source URL only if it's a page the
// response actually consulted (ignoring a trailing slash or #fragment);
// anything else is treated as no source, i.e. an estimate.
func verifiedSource(url *string, seen map[string]bool) *string {
	if url == nil || strings.TrimSpace(*url) == "" {
		return nil
	}
	want := normalizeURL(*url)
	for u := range seen {
		if normalizeURL(u) == want {
			return url
		}
	}
	return nil
}

func normalizeURL(u string) string {
	u = strings.TrimSpace(u)
	if i := strings.IndexByte(u, '#'); i >= 0 {
		u = u[:i]
	}
	return strings.TrimRight(u, "/")
}
