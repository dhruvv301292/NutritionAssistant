package ai

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/anthropics/anthropic-sdk-go"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

const readLabelToolName = "record_label"

var ErrNoLabel = errors.New("no nutrition label in photo")

// labelInput is the record_label tool's JSON.
type labelInput struct {
	Found              bool     `json:"found"`
	Name               string   `json:"name"`
	Brand              *string  `json:"brand"`
	Form               string   `json:"form"`
	Basis              string   `json:"basis"`
	BasisSize          *float64 `json:"basis_size"`
	BasisSizeEstimated bool     `json:"basis_size_estimated"`
	Calories           float64  `json:"calories"`
	Protein            float64  `json:"protein"`
	Carbs              float64  `json:"carbs"`
	Fat                float64  `json:"fat"`
	Fiber              *float64 `json:"fiber"`
	SodiumMg           *float64 `json:"sodium_mg"`
	SaltG              *float64 `json:"salt_g"`
	PiecesPerPack      *float64 `json:"pieces_per_pack"`
	PiecesPerServing   *float64 `json:"pieces_per_serving"`
	PackSize           *float64 `json:"pack_size"`
	AmountQuantity     float64  `json:"amount_quantity"`
	AmountUnit         string   `json:"amount_unit"`
	AmountPreparation  *string  `json:"amount_preparation"`
}

var (
	labelBases = map[string]bool{"serving": true, "piece": true, "100": true}
	labelUnits = func() map[string]bool {
		m := map[string]bool{"pack": true}
		for _, u := range ParseUnits {
			m[u] = true
		}
		return m
	}()
	labelForms = map[string]bool{nutrition.FormSolid: true, nutrition.FormLiquid: true}
)

// ReadLabel reads a nutrition label photo (any language) and the user's
// amount text. The model only copies numbers as printed, estimates a
// missing serving/piece weight, and reads the amount against the label;
// nutrition.FromLabel does all the math.
func (c *Client) ReadLabel(ctx context.Context, image []byte, mediaType, amountText string) (nutrition.Label, error) {
	num := func(desc string) map[string]any { return map[string]any{"type": "number", "description": desc} }
	optNum := func(desc string) map[string]any {
		return map[string]any{"type": []string{"number", "null"}, "description": desc}
	}
	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"found":                map[string]any{"type": "boolean", "description": "false if the photo has no readable nutrition table"},
			"name":                 map[string]any{"type": "string", "description": "product name translated to plain English (e.g. 'Matcha Langue de Chat')"},
			"brand":                map[string]any{"type": []string{"string", "null"}, "description": "brand or maker if printed, in English/romaji"},
			"form":                 map[string]any{"type": "string", "enum": []string{"solid", "liquid"}},
			"basis":                map[string]any{"type": "string", "enum": []string{"serving", "piece", "100"}, "description": "what the printed values are per: one serving, one piece, or 100 g/ml"},
			"basis_size":           optNum("g (solid) or ml (liquid) of one serving/piece as printed; if not printed, your best estimate. null only for basis 100"),
			"basis_size_estimated": map[string]any{"type": "boolean", "description": "true if basis_size was not printed and you estimated it"},
			"calories":             num("kcal per basis, as printed"),
			"protein":              num("g per basis, as printed"),
			"carbs":                num("g per basis, as printed"),
			"fat":                  num("g per basis, as printed"),
			"fiber":                optNum("g per basis; null if not printed"),
			"sodium_mg":            optNum("mg sodium per basis if the label gives sodium (convert g to mg only by moving the unit); null otherwise"),
			"salt_g":               optNum("g salt / salt equivalent per basis if the label gives salt (e.g. 食塩相当量); null otherwise"),
			"pieces_per_pack":      optNum("pieces in the pack if printed (e.g. 内容量 3枚 → 3)"),
			"pieces_per_serving":   optNum("for basis serving: how many pieces one serving is, if the serving size names a count (e.g. 'Serving size 2 tortillas (52g)' → 2, '3 cookies (30g)' → 3); null otherwise"),
			"pack_size":            optNum("g or ml of the whole pack if printed"),
			"amount_quantity":      num("how much the user had, read from their amount text"),
			"amount_preparation": map[string]any{"type": []string{"string", "null"},
				"description": "if the user says the amount was weighed prepared (e.g. '136 g of cooked ground chicken' → 'cooked'; also grilled, boiled, baked, fried...), that word; null otherwise"},
			"amount_unit": map[string]any{"type": "string", "enum": append(append([]string{}, ParseUnits...), "pack"),
				"description": "unit of amount_quantity, as the user said it (oz on a drink means fluid ounces). A bare number on a per-piece label means count; 'half the box' is 0.5 pack; 'a serving' is 1 serving"},
		},
		Required: []string{"found", "name", "form", "basis", "basis_size", "basis_size_estimated", "calories", "protein", "carbs", "fat",
			"fiber", "sodium_mg", "salt_g", "pieces_per_pack", "pieces_per_serving", "pack_size", "amount_quantity", "amount_unit", "amount_preparation"},
	}, readLabelToolName)

	system := "You read nutrition labels from photos, in any language. Copy every number exactly as printed; " +
		"never convert or compute values. Translate the product name to English. Set basis to what the values are per. " +
		"If a serving/piece weight is not printed, estimate it in basis_size and set basis_size_estimated. " +
		"If the label gives salt (or salt equivalent) instead of sodium, put it in salt_g. " +
		"Read the user's amount text against the label. If there is no readable nutrition table, set found to false. " +
		"Always answer by calling " + readLabelToolName + " exactly once."

	user := anthropic.NewUserMessage(
		anthropic.NewImageBlockBase64(mediaType, base64.StdEncoding.EncodeToString(image)),
		anthropic.NewTextBlock("Amount: "+amountText),
	)
	params := anthropic.MessageNewParams{
		Model:     "claude-sonnet-5-5",
		MaxTokens: 16000,
		System:    []anthropic.TextBlockParam{{Text: system}},
		Tools:     []anthropic.ToolUnionParam{tool},
		Messages:  []anthropic.MessageParam{user},
	}

	// Sonnet 5.5 rejects a forced tool_choice, so the only tool is offered
	// with auto and the prompt names it; retry once if it answers in text.
	for attempt := 0; attempt < 2; attempt++ {
		message, err := c.anthropic.Messages.New(ctx, params)
		if err != nil {
			return nutrition.Label{}, fmt.Errorf("anthropic request failed: %w", err)
		}
		for _, block := range message.Content {
			if block.Type == "tool_use" && block.Name == readLabelToolName {
				return decodeLabel(block.Input)
			}
		}
		params.Messages = []anthropic.MessageParam{user, anthropic.NewUserMessage(anthropic.NewTextBlock("Call " + readLabelToolName + " now."))}
	}
	return nutrition.Label{}, errNoToolUse
}

// decodeLabel validates the tool input and maps it to nutrition.Label.
func decodeLabel(input []byte) (nutrition.Label, error) {
	var in labelInput
	if err := json.Unmarshal(input, &in); err != nil {
		return nutrition.Label{}, fmt.Errorf("failed to decode tool_use input: %w", err)
	}
	if !in.Found {
		return nutrition.Label{}, ErrNoLabel
	}
	if !labelBases[in.Basis] || !labelUnits[in.AmountUnit] || !labelForms[in.Form] {
		return nutrition.Label{}, fmt.Errorf("label reading has unknown basis %q, unit %q or form %q", in.Basis, in.AmountUnit, in.Form)
	}
	return nutrition.Label{
		Name: in.Name, Brand: in.Brand, Form: in.Form,
		Basis: in.Basis, BasisSize: in.BasisSize, BasisSizeEstimated: in.BasisSizeEstimated,
		Calories: in.Calories, Protein: in.Protein, Carbs: in.Carbs, Fat: in.Fat,
		Fiber: in.Fiber, SodiumMg: in.SodiumMg, SaltG: in.SaltG,
		PiecesPerPack: in.PiecesPerPack, PiecesPerServing: in.PiecesPerServing, PackSize: in.PackSize,
		AmountQuantity: in.AmountQuantity, AmountUnit: in.AmountUnit, AmountPreparation: in.AmountPreparation,
	}, nil
}
