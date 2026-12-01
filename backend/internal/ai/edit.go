package ai

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/anthropics/anthropic-sdk-go"
)

const editMealToolName = "record_meal_changes"

// EditMeal turns a follow-up message ("make the soup the large bowl", "and
// a cookie", "remove the coke") into changes against the items already on
// the card. Only rows the user talks about appear in the result.
func (c *Client) EditMeal(ctx context.Context, text string, current []CurrentItem) ([]MealChange, error) {
	change := parsedItemProperties()
	change["op"] = map[string]any{"type": "string", "enum": []string{"add", "update", "remove"},
		"description": "add: a new food (fill name, quantity, unit, preparation, brand). update: new amount for an existing row (fill ref, quantity, unit). remove: drop an existing row (fill ref)."}
	change["ref"] = map[string]any{"type": "string", "description": "the ref of the existing row, copied exactly from the current items; empty for add"}

	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"changes": map[string]any{
				"type":  "array",
				"items": map[string]any{"type": "object", "properties": change, "required": []string{"op"}},
			},
		},
		Required: []string{"changes"},
	}, editMealToolName)
	tool.OfTool.CacheControl = anthropic.NewCacheControlEphemeralParam()

	system := anthropic.TextBlockParam{
		Text: "The user is logging one meal. You get the foods already on their meal card " +
			"(each with a ref, its current amount in g or ml, and its serving/piece size when known) " +
			"and a new message. Return only the changes the message asks for: add new foods, " +
			"update the amount of an existing row, or remove a row. Never list rows the user " +
			"didn't mention. Refs must be copied from the current items. If the user says it was " +
			"a different food (\"it was diet coke, not regular\"), remove the old row and add the " +
			"new food. Amounts use the same units as adding a food; for an update given by size " +
			"or weight, use the row's own unit (g or ml). Never compute nutrition. " +
			"If the message asks for nothing you can do, return an empty list.",
	}
	system.CacheControl = anthropic.NewCacheControlEphemeralParam()

	currentJSON, err := json.Marshal(current)
	if err != nil {
		return nil, err
	}
	message, err := c.anthropic.Messages.New(ctx, anthropic.MessageNewParams{
		Model:      anthropic.ModelClaudeHaiku4_5,
		MaxTokens:  1024,
		System:     []anthropic.TextBlockParam{system},
		ToolChoice: anthropic.ToolChoiceParamOfTool(editMealToolName),
		Tools:      []anthropic.ToolUnionParam{tool},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(anthropic.NewTextBlock("Current items: " + string(currentJSON) + "\n\nMessage: " + text)),
		},
	})
	if err != nil {
		return nil, fmt.Errorf("anthropic request failed: %w", err)
	}
	for _, block := range message.Content {
		if block.Type == "tool_use" && block.Name == editMealToolName {
			return decodeMealChanges(block.Input)
		}
	}
	return nil, errNoToolUse
}

// decodeMealChanges reads the tool input and drops changes that can't be
// applied (unknown op, missing ref or name, non-positive amount).
func decodeMealChanges(input []byte) ([]MealChange, error) {
	var payload struct {
		Changes []MealChange `json:"changes"`
	}
	if err := json.Unmarshal(input, &payload); err != nil {
		return nil, fmt.Errorf("failed to decode tool_use input: %w", err)
	}
	out := []MealChange{}
	for _, ch := range payload.Changes {
		switch ch.Op {
		case "add":
			if ch.Name == "" {
				continue
			}
		case "update":
			if ch.Ref == "" || ch.Quantity <= 0 {
				continue
			}
		case "remove":
			if ch.Ref == "" {
				continue
			}
		default:
			continue
		}
		out = append(out, ch)
	}
	return out, nil
}
