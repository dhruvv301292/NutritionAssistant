package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"

	"github.com/anthropics/anthropic-sdk-go"
)

const parseRecipeToolName = "record_recipe"

// ParsedRecipeItem is one ingredient plus the follow-up flags the app uses
// to decide what to ask the user. LabelIndex points into the labels slice
// passed to ParseRecipe (nil = no photo for this item).
type ParsedRecipeItem struct {
	ParsedItem
	Cooks           bool `json:"cooks"`
	QuantityMissing bool `json:"quantity_missing"`
	BrandQuestion   bool `json:"brand_question"`
	LabelIndex      *int `json:"label_index"`
}

type ParsedRecipe struct {
	Title string             `json:"title"`
	Form  string             `json:"form"`
	Items []ParsedRecipeItem `json:"items"`
}

// recipeUnits are the units an ingredient may use: everything except
// "batch", which only makes sense when logging a saved recipe.
func recipeUnits() []string {
	out := make([]string, 0, len(ParseUnits))
	for _, u := range ParseUnits {
		if u != "batch" {
			out = append(out, u)
		}
	}
	return out
}

// ParseRecipe turns a free-text recipe description into ingredients plus
// follow-up flags. labels are the names of nutrition-label photos the user
// attached; the model links each to one ingredient. Extraction only — no
// nutrition math.
func (c *Client) ParseRecipe(ctx context.Context, text string, labels []string) (ParsedRecipe, error) {
	itemProps := parsedItemProperties()
	itemProps["unit"] = map[string]any{"type": "string", "enum": recipeUnits(),
		"description": "The unit the user said; the app converts it (do not convert yourself). Weights: g, kg, oz, lb. Volumes: ml, l, oz (fluid ounces, for drinks), tsp, tbsp, cup. count for discrete pieces (eggs, slices). serving only when the user said serving/scoop/portion and gave no weight or volume. For an unlisted unit, estimate the amount in g (solids) or ml (drinks)."}
	itemProps["cooks"] = map[string]any{"type": "boolean", "description": "true if this ingredient changes weight when cooked: raw meat or fish, dry rice/grains/pasta, dried beans/lentils, raw vegetables that cook down. false for oil, sauces, spices, milk, protein powder, and anything the user says is already cooked."}
	itemProps["quantity_missing"] = map[string]any{"type": "boolean", "description": "true if the user gave no amount for this ingredient (set quantity to 0)."}
	itemProps["brand_question"] = map[string]any{"type": "boolean", "description": "true only for a packaged product where the brand changes the numbers (protein powder, bars, yogurt, packaged ground meat, pasta, bread, milk alternatives) and no brand was given. Never for produce, plain rice, oil, spices, eggs, and never for an item with a label_index."}
	itemProps["label_index"] = map[string]any{"type": []string{"integer", "null"}, "description": "index into the attached labels list of the photo that belongs to this item; null if none. Every label index must appear on exactly one item. A label the user did not mention becomes its own item named by the label, with quantity_missing true."}
	required := []string{"name", "quantity", "unit", "preparation", "brand", "volume_in_g", "cooks", "quantity_missing", "brand_question", "label_index"}

	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"title": map[string]any{"type": "string", "description": "a short, plain name for the recipe (2-5 words), e.g. 'Chicken Rice Bowl'"},
			"form":  map[string]any{"type": "string", "enum": []string{"solid", "liquid"}, "description": "liquid for lattes, smoothies, soups and other drinks; solid otherwise"},
			"items": map[string]any{
				"type":  "array",
				"items": map[string]any{"type": "object", "properties": itemProps, "required": required},
			},
		},
		Required: []string{"title", "form", "items"},
	}, parseRecipeToolName)
	tool.OfTool.CacheControl = anthropic.NewCacheControlEphemeralParam()

	system := anthropic.TextBlockParam{
		Text: "The user is describing a recipe they make. Extract its title, whether the " +
			"finished dish is solid or liquid, and every ingredient with the amount, unit, " +
			"preparation and brand they gave. Set the flags per the schema descriptions. " +
			"Never compute nutrition and never guess a missing amount: set quantity_missing instead.",
	}
	system.CacheControl = anthropic.NewCacheControlEphemeralParam()

	labelsJSON, err := json.Marshal(labels)
	if err != nil {
		return ParsedRecipe{}, err
	}
	message, err := c.anthropic.Messages.New(ctx, anthropic.MessageNewParams{
		Model:      anthropic.ModelClaudeHaiku4_5,
		MaxTokens:  2048,
		System:     []anthropic.TextBlockParam{system},
		ToolChoice: anthropic.ToolChoiceParamOfTool(parseRecipeToolName),
		Tools:      []anthropic.ToolUnionParam{tool},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(anthropic.NewTextBlock("Labels: " + string(labelsJSON) + "\n\nRecipe: " + text)),
		},
	})
	if err != nil {
		return ParsedRecipe{}, fmt.Errorf("anthropic request failed: %w", err)
	}
	for _, block := range message.Content {
		if block.Type == "tool_use" && block.Name == parseRecipeToolName {
			return decodeParsedRecipe(block.Input, len(labels))
		}
	}
	return ParsedRecipe{}, errNoToolUse
}

// decodeParsedRecipe validates the tool input: units must be valid recipe
// units, form defaults to solid, and label indexes outside [0,labelCount)
// or already used by an earlier item are dropped.
func decodeParsedRecipe(input []byte, labelCount int) (ParsedRecipe, error) {
	var r ParsedRecipe
	if err := json.Unmarshal(input, &r); err != nil {
		return ParsedRecipe{}, fmt.Errorf("failed to decode tool_use input: %w", err)
	}
	switch r.Form {
	case "solid", "liquid":
	case "":
		r.Form = "solid"
	default:
		return ParsedRecipe{}, fmt.Errorf("invalid recipe form %q", r.Form)
	}
	units := recipeUnits()
	used := map[int]bool{}
	for i := range r.Items {
		it := &r.Items[i]
		if !slices.Contains(units, it.Unit) {
			return ParsedRecipe{}, fmt.Errorf("invalid unit %q for ingredient %q", it.Unit, it.Name)
		}
		if it.LabelIndex != nil {
			idx := *it.LabelIndex
			if idx < 0 || idx >= labelCount || used[idx] {
				it.LabelIndex = nil
			} else {
				used[idx] = true
			}
		}
	}
	return r, nil
}
