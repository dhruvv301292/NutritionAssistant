package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/anthropics/anthropic-sdk-go"
)

const parseMealToolName = "record_meal_items"
const estimateNutritionToolName = "record_nutrition_estimate"
const verifyBrandMatchToolName = "record_brand_match_verdict"

// ParseUnits are the units the AI may return for an amount; the backend
// converts every one of them (nutrition.ToBasis).
var ParseUnits = []string{"g", "kg", "oz", "lb", "ml", "l", "tsp", "tbsp", "cup", "count", "serving", "batch"}

const generateMealTitleToolName = "record_meal_title"

var errNoToolUse = errors.New("model did not return a tool_use block")

type Client struct {
	anthropic anthropic.Client
}

func NewClient() *Client {
	// anthropic.NewClient defaults to os.LookupEnv("ANTHROPIC_API_KEY")
	return &Client{anthropic: anthropic.NewClient()}
}

// ParseMeal turns a free-text meal description into structured items. The
// LLM's only responsibility is extraction — it never computes nutrition;
// that stays in the Go nutrition engine (see CLAUDE.md's Key Architecture
// Rule). Forcing tool_choice ensures the model must return arguments
// matching our schema rather than a free-form reply we'd have to parse
// ourselves.
func (c *Client) ParseMeal(ctx context.Context, text string) (ParsedMeal, error) {
	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"items": map[string]any{
				"type": "array",
				"items": map[string]any{
					"type":       "object",
					"properties": parsedItemProperties(),
					"required":   []string{"name", "quantity", "unit", "preparation", "brand", "volume_in_g"},
				},
			},
		},
		Required: []string{"items"},
	}, parseMealToolName)
	// Cache breakpoint: this tool schema is identical on every call, so
	// caching it means only the user's meal text (a few dozen tokens) is
	// billed at full price — the schema itself is billed once per cache
	// window (default 5 min) instead of on every request.
	tool.OfTool.CacheControl = anthropic.NewCacheControlEphemeralParam()

	// Haiku, not Sonnet: this is constrained extraction against a forced
	// tool schema, not open-ended reasoning — cheaper model, same task.
	message, err := c.anthropic.Messages.New(ctx, anthropic.MessageNewParams{
		Model:      anthropic.ModelClaudeHaiku4_5,
		MaxTokens:  1024,
		ToolChoice: anthropic.ToolChoiceParamOfTool(parseMealToolName),
		Tools:      []anthropic.ToolUnionParam{tool},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(anthropic.NewTextBlock(text)),
		},
	})
	if err != nil {
		return ParsedMeal{}, fmt.Errorf("anthropic request failed: %w", err)
	}

	for _, block := range message.Content {
		if block.Type != "tool_use" || block.Name != parseMealToolName {
			continue
		}
		var meal ParsedMeal
		if err := json.Unmarshal(block.Input, &meal); err != nil {
			return ParsedMeal{}, fmt.Errorf("failed to decode tool_use input: %w", err)
		}
		return meal, nil
	}

	return ParsedMeal{}, errNoToolUse
}

// EstimateNutrition asks the model to guess a food's typical nutrition
// values when it couldn't be found in our database or any external food
// API. This is the one place the LLM produces numbers that look like
// nutrition data — but it's a draft, not a calculation: callers must
// surface it as an editable suggestion and never persist or use it in a
// meal total until a human confirms or corrects it (see CLAUDE.md's Key
// Architecture Rule).
// brand, if non-empty, is folded into the prompt (so the model knows which
// specific branded product to search for) and stamped onto the returned
// estimate directly — not something the model fills into the tool schema
// itself, since it's already a known, structured value from the caller
// (the parsed meal item or an existing food match), not something to guess.
func (c *Client) EstimateNutrition(ctx context.Context, foodName, brand string) (NutritionEstimate, error) {
	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"name":         map[string]any{"type": "string", "description": "cleaned-up food name"},
			"calories":     map[string]any{"type": "number", "description": "kcal per 100 g (solid) or per 100 ml (liquid)"},
			"protein":      map[string]any{"type": "number", "description": "grams per 100 g/ml"},
			"carbs":        map[string]any{"type": "number", "description": "grams per 100 g/ml"},
			"fat":          map[string]any{"type": "number", "description": "grams per 100 g/ml"},
			"fiber":        map[string]any{"type": "number", "description": "grams per 100 g/ml"},
			"sodium":       map[string]any{"type": "number", "description": "milligrams per 100 g/ml"},
			"form":         map[string]any{"type": "string", "enum": []string{"solid", "liquid"}, "description": "liquid for drinks, shakes, milk, soups eaten as a drink; solid otherwise (yogurt, oatmeal and other spoonable foods are solid). Sets whether values are per 100 g or per 100 ml."},
			"serving_size": map[string]any{"type": "number", "description": "the product label's serving size in g (solid) or ml (liquid), e.g. 31 for one scoop of whey; for unbranded foods a typical single serving"},
			"source_url":   map[string]any{"type": []string{"string", "null"}, "description": "the exact URL of the page you took these values from (as it appeared in the search results or as fetched); null if you estimated them"},
			"piece_size":   map[string]any{"type": "number", "description": "size of ONE discrete piece/container in g or ml (one egg ≈ 50, one slice of bread ≈ 40, one 12 fl oz can ≈ 355). Omit for foods without a natural piece (rice, sauce, oil)."},
		},
		Required: []string{"name", "calories", "protein", "carbs", "fat", "fiber", "sodium", "form", "serving_size", "source_url"},
	}, estimateNutritionToolName)
	// Cache breakpoints on both the tool schema and the system instructions
	// below: neither changes between calls, only the food name does. Once
	// cached, a repeat estimate request only pays full price for the short
	// food-name user message.
	tool.OfTool.CacheControl = anthropic.NewCacheControlEphemeralParam()

	system := anthropic.TextBlockParam{
		Text: "Estimate typical nutrition values for the given food. The user " +
			"is in the United States: unless another country is named, use the " +
			"US version of a branded product, its US nutrition label, and US " +
			"container and serving sizes (a can of soda is 12 fl oz = 355 ml). If a " +
			"preparation state (raw/cooked/grilled/etc.) is mentioned, use " +
			"values for that specific state — cooked and raw nutrition profiles " +
			"differ meaningfully (cooking concentrates most nutrients per gram via " +
			"water loss). If the food is a branded product or a chain restaurant " +
			"item, use the web_search tool to find the brand's or chain's official " +
			"nutrition page, then open that page with web_fetch and take its " +
			"published values. Fetch the item's own page, using its URL exactly " +
			"as it appears in the search results (e.g. .../menu/<category>/<item>), " +
			"never the site's homepage or a guessed URL. If the item's own page " +
			"isn't in the results, search again limited to the brand's site " +
			"(e.g. 'site:chick-fil-a.com spicy chicken sandwich') before falling " +
			"back. Don't rely on memory or search snippets, since exact values " +
			"matter and change over time. The official site (the " +
			"brand's own domain) always wins over third-party calorie sites " +
			"(MyNetDiary, MyFitnessPal, nutribit, FatSecret and the like), which " +
			"are often wrong; use those only when the brand publishes nothing. " +
			"For unbranded generic foods, a web search usually isn't " +
			"necessary. Once you have the values (searched or estimated), call " +
			estimateNutritionToolName + " with the result.",
	}
	system.CacheControl = anthropic.NewCacheControlEphemeralParam()

	webSearch := anthropic.ToolUnionParam{OfWebSearchTool20260209: &anthropic.WebSearchTool20260209Param{
		MaxUses: anthropic.Int(5),
	}}
	// Search snippets often leave out the official page's numbers, so the
	// model opens that page in full instead of settling for a third-party
	// snippet.
	webFetch := anthropic.ToolUnionParam{OfWebFetchTool20260209: &anthropic.WebFetchTool20260209Param{
		MaxUses:          anthropic.Int(2),
		MaxContentTokens: anthropic.Int(20000),
	}}

	userText := foodName
	if brand != "" {
		userText = brand + " " + foodName
	}

	// ToolChoice is left at the default (auto) rather than forced onto
	// estimateNutritionToolName, since forcing it would prevent Claude from
	// ever calling web_search first — it needs the freedom to search, then
	// call our tool with what it found. web_search itself runs server-side
	// within this single request/response; no manual tool-result loop
	// needed here.
	params := anthropic.MessageNewParams{
		// claude-sonnet-4-5 was retired 2026-11-30. Sonnet 5.5 thinks by
		// default and thinking tokens count against MaxTokens, hence 16000.
		Model:     "claude-sonnet-5-5",
		MaxTokens: 16000,
		System:    []anthropic.TextBlockParam{system},
		Tools:     []anthropic.ToolUnionParam{tool, webSearch, webFetch},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(anthropic.NewTextBlock(userText)),
		},
	}

	message, err := c.anthropic.Messages.New(ctx, params)
	if err != nil {
		return NutritionEstimate{}, fmt.Errorf("anthropic request failed: %w", err)
	}
	if estimate, ok := extractEstimate(message); ok {
		estimate.SourceURL = verifiedSource(estimate.SourceURL, consultedURLs(rawBlocks(message)))
		return withBrand(estimate, brand), nil
	}

	// auto tool_choice occasionally lets the model stop after searching
	// without ever calling our tool (e.g. it ran out of budget mid-search,
	// or decided the search results were the final answer). Retry once,
	// forcing the tool directly with no web_search available — worse
	// accuracy for that one retry, but still correct behavior (an
	// estimate) rather than a hard failure on what's now the primary path.
	// Sonnet 5.5 rejects forced tool_choice (tool/any) with a 400, so the
	// retry keeps auto but leaves our tool as the only one available and
	// says so in the user message.
	params.Tools = []anthropic.ToolUnionParam{tool}
	params.Messages = []anthropic.MessageParam{
		anthropic.NewUserMessage(anthropic.NewTextBlock(userText + "\n\nCall " + estimateNutritionToolName + " now with your best estimate.")),
	}
	message, err = c.anthropic.Messages.New(ctx, params)
	if err != nil {
		return NutritionEstimate{}, fmt.Errorf("anthropic request failed: %w", err)
	}
	if estimate, ok := extractEstimate(message); ok {
		estimate.SourceURL = nil // no web tools on this retry: always an estimate
		return withBrand(estimate, brand), nil
	}

	return NutritionEstimate{}, errNoToolUse
}

func withBrand(estimate NutritionEstimate, brand string) NutritionEstimate {
	if brand != "" {
		estimate.Brand = &brand
	}
	return estimate
}

// GenerateMealTitle comes up with a short, plain name for a logged meal
// based on its ingredient list (e.g. "chicken thigh, white rice, broccoli"
// -> "Chicken, Rice & Broccoli"). Purely cosmetic — never affects matching, calculation, or
// anything else in the nutrition pipeline — so a forced-schema Haiku call
// is enough, same tier as VerifyBrandMatch.
func (c *Client) GenerateMealTitle(ctx context.Context, ingredients []string) (string, error) {
	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"title": map[string]any{"type": "string", "description": "a short, plain, descriptive title (2-5 words) naming the main foods in this meal, e.g. 'Chicken, Rice & Broccoli' or 'Greek Yogurt Bowl'; a branded food keeps its brand and drops its flavor, e.g. 'David Fudge Brownie Protein Bar (brand: David)' -> 'David Protein Bar' — no puns, jokes or adjectives, no quotes around it"},
		},
		Required: []string{"title"},
	}, generateMealTitleToolName)

	prompt := "Ingredients: " + strings.Join(ingredients, ", ") +
		"\n\nName this meal simply by its main foods. Keep the brand name of any branded food (marked \"brand:\"), followed by the kind of product, without its flavor."

	message, err := c.anthropic.Messages.New(ctx, anthropic.MessageNewParams{
		Model:      anthropic.ModelClaudeHaiku4_5,
		MaxTokens:  256,
		ToolChoice: anthropic.ToolChoiceParamOfTool(generateMealTitleToolName),
		Tools:      []anthropic.ToolUnionParam{tool},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(anthropic.NewTextBlock(prompt)),
		},
	})
	if err != nil {
		return "", fmt.Errorf("anthropic request failed: %w", err)
	}

	for _, block := range message.Content {
		if block.Type != "tool_use" || block.Name != generateMealTitleToolName {
			continue
		}
		var result struct {
			Title string `json:"title"`
		}
		if err := json.Unmarshal(block.Input, &result); err != nil {
			return "", fmt.Errorf("failed to decode tool_use input: %w", err)
		}
		return result.Title, nil
	}

	return "", errNoToolUse
}

// VerifyBrandMatch asks the model whether a candidate database row is the
// same branded product the user asked for. This is a last-resort tiebreaker
// for the case where trigram brand similarity falls in an ambiguous middle
// zone (see foods/repository.go's brandAmbiguousLow/High) — not confidently
// a match, not confidently a mismatch (e.g. "opti nutrition" vs "optimum
// nutrition", or a minor misspelling). The model only answers yes/no on a
// specific pairing; it never generates nutrition values here, so it can't
// introduce the kind of confidently-wrong data EstimateNutrition is
// explicitly allowed to (and which still goes through human review).
func (c *Client) VerifyBrandMatch(ctx context.Context, queryBrand, queryProduct, candidateBrand, candidateName string) (bool, error) {
	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"same_product": map[string]any{"type": "boolean", "description": "true only if the candidate is the same specific branded product the user asked for — not just the same category or a similar product from a different brand"},
		},
		Required: []string{"same_product"},
	}, verifyBrandMatchToolName)

	prompt := fmt.Sprintf(
		"User asked for: %q (brand: %q)\nDatabase candidate: %q (brand: %q)\n\n"+
			"Is the database candidate the same specific branded product the user asked "+
			"for? Answer false if it's a different brand, even if the product type "+
			"matches (e.g. a different brand's protein shake is NOT a match).",
		queryProduct, queryBrand, candidateName, candidateBrand,
	)

	// Haiku, not Sonnet: a forced-schema yes/no verdict on a specific
	// pairing, not open-ended reasoning.
	message, err := c.anthropic.Messages.New(ctx, anthropic.MessageNewParams{
		Model:      anthropic.ModelClaudeHaiku4_5,
		MaxTokens:  256,
		ToolChoice: anthropic.ToolChoiceParamOfTool(verifyBrandMatchToolName),
		Tools:      []anthropic.ToolUnionParam{tool},
		Messages: []anthropic.MessageParam{
			anthropic.NewUserMessage(anthropic.NewTextBlock(prompt)),
		},
	})
	if err != nil {
		return false, fmt.Errorf("anthropic request failed: %w", err)
	}

	for _, block := range message.Content {
		if block.Type != "tool_use" || block.Name != verifyBrandMatchToolName {
			continue
		}
		var verdict struct {
			SameProduct bool `json:"same_product"`
		}
		if err := json.Unmarshal(block.Input, &verdict); err != nil {
			return false, fmt.Errorf("failed to decode tool_use input: %w", err)
		}
		return verdict.SameProduct, nil
	}

	return false, errNoToolUse
}

func extractEstimate(message *anthropic.Message) (NutritionEstimate, bool) {
	for _, block := range message.Content {
		if block.Type != "tool_use" || block.Name != estimateNutritionToolName {
			continue
		}
		var estimate NutritionEstimate
		if err := json.Unmarshal(block.Input, &estimate); err != nil {
			return NutritionEstimate{}, false
		}
		return estimate, true
	}
	return NutritionEstimate{}, false
}

// parsedItemProperties is the JSON schema for one parsed food item, shared
// by ParseMeal and EditMeal's "add" changes.
func parsedItemProperties() map[string]any {
	return map[string]any{
		"name":        map[string]any{"type": "string", "description": "the food's name, as plainly as possible — strip subjective/filler words (e.g. 'chicken thigh', not 'delicious chicken'), but KEEP words that distinguish one product variant from another, since e.g. 'diet'/'zero'/'zero sugar'/'light' change the nutrition values and must not be dropped. IMPORTANT: name and brand are concatenated as 'brand name' later — name must NEVER repeat the brand or any word/spelling that IS the brand under a different name (Coke/Coca-Cola, Coors/Coors, Bud/Budweiser are the same brand). Correct: brand='Coca-Cola', name='Zero Sugar' (for coke zero) or name='Diet' (for diet coke) or name='' (for plain coke, nothing to add beyond the brand itself). Wrong: name='Diet Coke' or name='Cola' when brand is already 'Coca-Cola' — that duplicates to 'Coca-Cola Diet Coke' / 'Coca-Cola Cola'. If brand is null, name stands alone and should include the generic category word (e.g. name='cola')."},
		"quantity":    map[string]any{"type": "number"},
		"unit":        map[string]any{"type": "string", "enum": ParseUnits, "description": "The unit the user said; the app converts it (do not convert yourself). Weights: g, kg, oz, lb. Volumes: ml, l, oz (fluid ounces, for drinks), tsp, tbsp, cup. count for discrete pieces/containers (eggs, slices, bars, cans, bottles). serving only when the user said serving/scoop/portion and gave no weight or volume (also for a saved recipe: 'one serving of my latte' is 1 serving). batch: a share of a saved recipe's whole batch, e.g. 0.5 for half, 1 for the whole thing. For an unlisted unit, estimate the amount in g (solids) or ml (drinks). Size words with no number (large/small/bowl/cup/plate/regular) mean your best estimate of that size in g or ml, not serving."},
		"volume_in_g": map[string]any{"type": []string{"number", "null"}, "description": "When unit is a volume (ml, l, tsp, tbsp, cup, or fluid oz): your best estimate of that amount's weight in g (e.g. 2 tbsp peanut butter ≈ 32). Used only if the food is stored by weight. null otherwise."},
		"preparation": map[string]any{"type": []string{"string", "null"}, "description": "e.g. 'raw', 'grilled', 'cooked' — null if not specified"},
		"brand":       map[string]any{"type": []string{"string", "null"}, "description": "e.g. 'Quest'. Expand common brand abbreviations/initialisms to the full brand name (e.g. 'ON' or 'on' before a protein product means 'Optimum Nutrition', not the word \"on\" — don't fold it into name or drop it as a filler word). Null only if no brand is mentioned at all."},
	}
}

const estimateCookedYieldToolName = "record_cooked_yield"

// EstimateCookedYield suggests a typical cooked weight / raw (as sold)
// weight ratio for a food. The model only gives the number; the backend
// validates it and does all nutrition math with it.
func (c *Client) EstimateCookedYield(ctx context.Context, foodName string) (float64, error) {
	tool := anthropic.ToolUnionParamOfTool(anthropic.ToolInputSchemaParam{
		Properties: map[string]any{
			"cooked_yield": map[string]any{"type": "number", "description": "typical cooked weight ÷ raw (as sold) weight, e.g. 0.75 for ground chicken, 3.0 for dry rice boiled"},
		},
		Required: []string{"cooked_yield"},
	}, estimateCookedYieldToolName)

	prompt := fmt.Sprintf("Food (raw, as sold): %q\n\nWhen this food is cooked the usual home way, what is "+
		"the typical ratio of its cooked weight to its raw weight? Meat and fish lose water (below 1); "+
		"dry grains and pasta absorb water (above 1).", foodName)

	// Haiku: one number from common cooking knowledge, no search.
	message, err := c.anthropic.Messages.New(ctx, anthropic.MessageNewParams{
		Model:      anthropic.ModelClaudeHaiku4_5,
		MaxTokens:  256,
		ToolChoice: anthropic.ToolChoiceParamOfTool(estimateCookedYieldToolName),
		Tools:      []anthropic.ToolUnionParam{tool},
		Messages:   []anthropic.MessageParam{anthropic.NewUserMessage(anthropic.NewTextBlock(prompt))},
	})
	if err != nil {
		return 0, fmt.Errorf("anthropic request failed: %w", err)
	}
	for _, block := range message.Content {
		if block.Type != "tool_use" || block.Name != estimateCookedYieldToolName {
			continue
		}
		var out struct {
			CookedYield float64 `json:"cooked_yield"`
		}
		if err := json.Unmarshal(block.Input, &out); err != nil {
			return 0, fmt.Errorf("failed to decode tool_use input: %w", err)
		}
		return out.CookedYield, nil
	}
	return 0, errNoToolUse
}
