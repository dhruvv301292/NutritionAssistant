package ai

// ParsedItem mirrors the structured output schema from CLAUDE.md's Day 22
// design: the LLM extracts these fields from free text and nothing else —
// no nutrition values, no matching against the food catalog. That work
// belongs to the Go nutrition engine.
type ParsedItem struct {
	Name        string  `json:"name"`
	Quantity    float64 `json:"quantity"`
	Unit        string  `json:"unit"`
	Preparation *string `json:"preparation"`
	Brand       *string `json:"brand"`
	// For a volume amount: the AI's estimate of its weight in g.
	VolumeInG *float64 `json:"volume_in_g"`
}

type ParsedMeal struct {
	Items []ParsedItem `json:"items"`
}

// NutritionEstimate is a last-resort, user-editable guess at a food's
// macros when it's in neither our own database nor any external food API.
// Per CLAUDE.md's Key Architecture Rule, this is explicitly NOT trusted as
// a calculation result — the client must show it as a draft the user can
// correct before it's saved to the foods table.
type NutritionEstimate struct {
	Name string `json:"name"`
	// Brand is carried through from the caller rather than guessed by the
	// model (see EstimateNutrition) — it's not part of the tool schema the
	// model fills in, only stamped onto the result afterward, so a later
	// Create can persist it and future lookups for the same branded product
	// match by brand instead of silently creating a near-duplicate row with
	// brand=NULL (see foods/repository.go's brand-based matching).
	Brand    *string `json:"brand,omitempty"`
	Calories float64 `json:"calories"`
	Protein  float64 `json:"protein"`
	Carbs    float64 `json:"carbs"`
	Fat      float64 `json:"fat"`
	Fiber    float64 `json:"fiber"`
	Sodium   float64 `json:"sodium"`
	// Values above are per 100 g (Form solid) or per 100 ml (Form liquid).
	Form string `json:"form"`
	// SourceURL is the page the values were taken from, kept only if the
	// response really consulted it (see verifiedSource); nil = estimated.
	SourceURL   *string  `json:"source_url"`
	ServingSize *float64 `json:"serving_size,omitempty"`
	PieceSize   *float64 `json:"piece_size,omitempty"`
}

// CurrentItem is one row already on the user's meal card, sent with an edit
// message so the model can refer to it by Ref.
type CurrentItem struct {
	Ref         string   `json:"ref"`
	Name        string   `json:"name"`
	Quantity    float64  `json:"quantity"`
	Unit        string   `json:"unit"`
	ServingSize *float64 `json:"serving_size"`
	PieceSize   *float64 `json:"piece_size"`
}

// MealChange is one edit the model asks for. "add" uses the embedded
// ParsedItem fields; "update" uses Ref + Quantity + Unit (parse units — the
// app converts to g/ml, the model never does nutrition math); "remove"
// uses Ref.
type MealChange struct {
	Op  string `json:"op"`
	Ref string `json:"ref,omitempty"`
	ParsedItem
}
