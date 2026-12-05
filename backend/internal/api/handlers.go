package api

import (
	"encoding/json"
	"errors"
	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/auth"
	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/goals"
	"github.com/dhruvv301292/nutrichat/internal/meals"
	"github.com/dhruvv301292/nutrichat/internal/users"
	"github.com/go-chi/chi/v5"
	"log"
	"net/http"
	"strconv"
)

type Handler struct {
	foodService *foods.Service
	mealService *meals.Service
	aiClient    *ai.Client
	goalsRepo   *goals.Repository
	usersRepo   *users.Repository
	authSigner  *auth.Signer
	googleAuds  []string
	appleAuds   []string
	recipes     recipeService
	labels      labelReader // /recipes/label; defaults to aiClient
}

func NewHandler(food *foods.Service, meal *meals.Service, aiClient *ai.Client, goalsRepo *goals.Repository, usersRepo *users.Repository, authSigner *auth.Signer, googleAuds []string, appleAuds []string) *Handler {
	h := &Handler{
		foodService: food,
		mealService: meal,
		aiClient:    aiClient,
		goalsRepo:   goalsRepo,
		usersRepo:   usersRepo,
		authSigner:  authSigner,
		googleAuds:  googleAuds,
		appleAuds:   appleAuds,
	}
	if aiClient != nil { // avoid a typed-nil interface
		h.labels = aiClient
	}
	return h
}

type GoogleLoginRequest struct {
	IDToken string `json:"id_token"`
}

type GoogleLoginResponse struct {
	Token string     `json:"token"`
	User  users.User `json:"user"`
}

// GoogleLogin verifies a Google-issued ID token (obtained client-side via
// expo-auth-session), upserts the corresponding user, and issues our own
// session JWT — the token the client sends on every subsequent request.
// Google is only consulted here, not on the hot path.
func (h *Handler) GoogleLogin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	var req GoogleLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.IDToken == "" {
		http.Error(w, "id_token is required", http.StatusBadRequest)
		return
	}

	claims, err := auth.VerifyGoogleIDToken(r.Context(), req.IDToken, h.googleAuds)
	if err != nil {
		log.Printf("GoogleLogin: %v", err)
		http.Error(w, "invalid google id token", http.StatusUnauthorized)
		return
	}

	user, err := h.usersRepo.UpsertGoogleUser(r.Context(), claims.Sub, claims.Email, claims.Name)
	if err != nil {
		log.Printf("GoogleLogin: upsert user: %v", err)
		http.Error(w, "failed to sign in", http.StatusInternalServerError)
		return
	}

	token, err := h.authSigner.IssueSession(user.ID)
	if err != nil {
		log.Printf("GoogleLogin: issue session: %v", err)
		http.Error(w, "failed to sign in", http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(GoogleLoginResponse{Token: token, User: user})
}

type AppleLoginRequest struct {
	IDToken string `json:"id_token"`
	// Name is only present client-side on the user's very first-ever Apple
	// sign-in — Apple includes it in the initial authorization credential,
	// not in the identity token itself, and never resends it afterward.
	Name string `json:"name"`
}

type AppleLoginResponse struct {
	Token string     `json:"token"`
	User  users.User `json:"user"`
}

// AppleLogin verifies an Apple-issued identity token (obtained client-side
// via expo-apple-authentication), upserts the corresponding user, and
// issues our own session JWT — same shape as GoogleLogin.
func (h *Handler) AppleLogin(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	var req AppleLoginRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.IDToken == "" {
		http.Error(w, "id_token is required", http.StatusBadRequest)
		return
	}

	claims, err := auth.VerifyAppleIDToken(r.Context(), req.IDToken, h.appleAuds)
	if err != nil {
		log.Printf("AppleLogin: %v", err)
		http.Error(w, "invalid apple id token", http.StatusUnauthorized)
		return
	}

	user, err := h.usersRepo.UpsertAppleUser(r.Context(), claims.Sub, claims.Email, req.Name)
	if err != nil {
		log.Printf("AppleLogin: upsert user: %v", err)
		http.Error(w, "failed to sign in", http.StatusInternalServerError)
		return
	}

	token, err := h.authSigner.IssueSession(user.ID)
	if err != nil {
		log.Printf("AppleLogin: issue session: %v", err)
		http.Error(w, "failed to sign in", http.StatusInternalServerError)
		return
	}

	json.NewEncoder(w).Encode(AppleLoginResponse{Token: token, User: user})
}

// Me returns the authenticated user's profile — used on app cold start to
// resolve a stored session token back into a User without re-running the
// Google sign-in flow.
func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	user, err := h.usersRepo.FindByID(r.Context(), userID)
	if err != nil {
		http.Error(w, "failed to fetch user", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(user)
}

func Health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	response := map[string]string{
		"status": "ok",
	}
	json.NewEncoder(w).Encode(response)
}

func (h *Handler) CalculateMeal(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	var req meals.CalculateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	if len(req.Items) == 0 {
		http.Error(w, "items must not be empty", http.StatusBadRequest)
		return
	}
	response := h.mealService.Calculate(r.Context(), userID, req.Items)
	json.NewEncoder(w).Encode(response)
}

func (h *Handler) SaveMeal(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	var req meals.SaveRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	saved, err := h.mealService.Save(r.Context(), userID, req)
	switch {
	case err == nil:
		json.NewEncoder(w).Encode(saved)
	case errors.Is(err, meals.ErrInvalidSlot), errors.Is(err, meals.ErrNoItems), errors.Is(err, meals.ErrInvalidLoggedAt),
		errors.Is(err, meals.ErrInvalidQuantity), errors.Is(err, meals.ErrInvalidItem),
		errors.Is(err, foods.ErrFoodNotVisible), errors.Is(err, foods.ErrInvalidValues):
		http.Error(w, err.Error(), http.StatusBadRequest)
	default:
		log.Printf("save meal: %v", err)
		http.Error(w, "failed to save meal", http.StatusInternalServerError)
	}
}

// mealIDParam reads the {id} path segment of /meals/{id}.
func mealIDParam(r *http.Request) (int, bool) {
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	return id, err == nil && id > 0
}

func (h *Handler) DeleteMeal(w http.ResponseWriter, r *http.Request) {
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	mealID, ok := mealIDParam(r)
	if !ok {
		http.Error(w, "invalid meal id", http.StatusBadRequest)
		return
	}
	if err := h.mealService.Delete(r.Context(), userID, mealID); err != nil {
		if errors.Is(err, meals.ErrMealNotFound) {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		log.Printf("delete meal %d: %v", mealID, err)
		http.Error(w, "failed to delete meal", http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) UpdateMeal(w http.ResponseWriter, r *http.Request) {
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	mealID, ok := mealIDParam(r)
	if !ok {
		http.Error(w, "invalid meal id", http.StatusBadRequest)
		return
	}
	var req meals.UpdateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	err := h.mealService.Update(r.Context(), userID, mealID, req)
	switch {
	case err == nil:
		w.WriteHeader(http.StatusNoContent)
	case errors.Is(err, meals.ErrMealNotFound):
		http.Error(w, err.Error(), http.StatusNotFound)
	case errors.Is(err, meals.ErrInvalidSlot), errors.Is(err, meals.ErrNoItems),
		errors.Is(err, meals.ErrInvalidQuantity), errors.Is(err, meals.ErrDuplicateItem),
		errors.Is(err, meals.ErrMealItemNotFound):
		http.Error(w, err.Error(), http.StatusBadRequest)
	default:
		log.Printf("update meal %d: %v", mealID, err)
		http.Error(w, "failed to update meal", http.StatusInternalServerError)
	}
}

// MealsFirstDay returns {"first_day": "YYYY-MM-DD" | null}: the local date
// of the user's earliest meal, for limiting History's range.
func (h *Handler) MealsFirstDay(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	day, err := h.mealService.FirstLogDay(r.Context(), userID, tzOffsetMinutes(r))
	if err != nil {
		http.Error(w, "failed to fetch first day", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(map[string]*string{"first_day": day})
}

// MealSuggestions lists the user's usual foods per slot for Log a meal.
func (h *Handler) MealSuggestions(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	resp, err := h.mealService.Suggestions(r.Context(), userID, tzOffsetMinutes(r))
	if err != nil {
		http.Error(w, "failed to fetch suggestions", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(resp)
}

func (h *Handler) MealsToday(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	logs, err := h.mealService.Today(r.Context(), userID, tzOffsetMinutes(r))
	if err != nil {
		http.Error(w, "failed to fetch meals", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(logs)
}

// tzOffsetMinutes reads the client's local-vs-UTC offset (JS
// Date.getTimezoneOffset() convention: minutes local is BEHIND UTC), so
// "today"/daily-summary queries use the user's local calendar day instead
// of the server's UTC day. Missing/invalid values default to UTC (0).
func tzOffsetMinutes(r *http.Request) int {
	raw := r.URL.Query().Get("tz_offset_minutes")
	if raw == "" {
		return 0
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return 0
	}
	return v
}

func (h *Handler) DailySummary(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	date := r.URL.Query().Get("date")
	if date == "" {
		http.Error(w, "date query parameter is required (YYYY-MM-DD)", http.StatusBadRequest)
		return
	}
	summary, err := h.mealService.DailySummary(r.Context(), userID, date, tzOffsetMinutes(r))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	json.NewEncoder(w).Encode(summary)
}

type ChatMealRequest struct {
	Text string `json:"text"`
	// CurrentItems are the rows already on the meal card. When present the
	// text is read as an edit (add / update / remove) against them.
	CurrentItems []ai.CurrentItem `json:"current_items"`
}

type ChatMealResponse struct {
	Parsed             []ai.ParsedItem         `json:"parsed"`
	Changes            []ai.MealChange         `json:"changes,omitempty"`
	Result             meals.CalculateResponse `json:"result"`
	NeedsClarification bool                    `json:"needs_clarification"`
}

// needsClarification is true if any item couldn't be resolved cleanly —
// ambiguous matches or lookup failures — so the client knows to prompt the
// user with a follow-up rather than presenting partial/missing totals as
// if they were complete.
func needsClarification(items []meals.ItemResult) bool {
	for _, item := range items {
		if item.Ambiguous || item.Error != "" || item.Draft != nil {
			return true
		}
	}
	return false
}

// SaveFoodValues is the values editor's Save: label values per serving for
// a saved food or an unsaved draft, stored as the caller's own food (see
// foods.Service.SaveValues for the rules).
func (h *Handler) SaveFoodValues(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	var req foods.SaveValuesRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	food, err := h.foodService.SaveValues(r.Context(), userID, req)
	switch {
	case err == nil:
		json.NewEncoder(w).Encode(food)
	case errors.Is(err, foods.ErrInvalidValues):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, foods.ErrFoodNotVisible), errors.Is(err, foods.ErrNotOwned), errors.Is(err, foods.ErrNotFound):
		http.Error(w, "food not found", http.StatusNotFound)
	default:
		log.Printf("save food values: %v", err)
		http.Error(w, "failed to save food", http.StatusInternalServerError)
	}
}

// GetFood returns a food as the user sees it (their corrected copy of it
// if they have one); 404 for another user's food.
func (h *Handler) GetFood(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		http.Error(w, "invalid food id", http.StatusBadRequest)
		return
	}
	food, err := h.foodService.GetVisible(r.Context(), userID, id)
	switch {
	case err == nil:
		json.NewEncoder(w).Encode(food)
	case errors.Is(err, foods.ErrNotFound):
		http.Error(w, "food not found", http.StatusNotFound)
	default:
		log.Printf("get food: %v", err)
		http.Error(w, "failed to load food", http.StatusInternalServerError)
	}
}

// SetCookedYield changes the cooked/raw ratio of the user's cooked version
// of a food and returns it with its recomputed values.
func (h *Handler) SetCookedYield(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	id, err := strconv.Atoi(chi.URLParam(r, "id"))
	if err != nil {
		http.Error(w, "invalid food id", http.StatusBadRequest)
		return
	}
	var req struct {
		CookedYield float64 `json:"cooked_yield"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	food, err := h.foodService.SetCookedYield(r.Context(), userID, id, req.CookedYield)
	switch {
	case err == nil:
		json.NewEncoder(w).Encode(food)
	case errors.Is(err, foods.ErrInvalidValues):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, foods.ErrNotOwned), errors.Is(err, foods.ErrNotFound):
		http.Error(w, "food not found", http.StatusNotFound)
	default:
		log.Printf("set cooked yield: %v", err)
		http.Error(w, "failed to save ratio", http.StatusInternalServerError)
	}
}

// ChatMeal is the AI path end to end: free text in, structured nutrition
// out. The LLM only extracts items (ai.Client.ParseMeal); matching foods,
// converting units, and computing nutrition all happen in mealService,
// same deterministic engine the plain /meals/calculate endpoint uses.
func (h *Handler) ChatMeal(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	var req ChatMealRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	if req.Text == "" {
		http.Error(w, "text must not be empty", http.StatusBadRequest)
		return
	}

	if len(req.CurrentItems) > 0 {
		h.chatMealEdit(w, r, userID, req)
		return
	}

	parsed, err := h.aiClient.ParseMeal(r.Context(), req.Text)
	if err != nil {
		http.Error(w, "failed to parse meal text", http.StatusBadGateway)
		return
	}
	if len(parsed.Items) == 0 {
		http.Error(w, "no food items found in text", http.StatusUnprocessableEntity)
		return
	}

	items := make([]meals.ItemRequest, len(parsed.Items))
	for i, p := range parsed.Items {
		items[i] = toItemRequest(p)
	}

	result := h.mealService.Calculate(r.Context(), userID, items)
	json.NewEncoder(w).Encode(ChatMealResponse{
		Parsed:             parsed.Items,
		Result:             result,
		NeedsClarification: needsClarification(result.Items),
	})
}

// chatMealEdit handles a follow-up message against the rows on the card:
// only added foods are looked up; updates/removes go back for the app to
// apply. An empty result is a valid answer (nothing to change).
func (h *Handler) chatMealEdit(w http.ResponseWriter, r *http.Request, userID int, req ChatMealRequest) {
	changes, err := h.aiClient.EditMeal(r.Context(), req.Text, req.CurrentItems)
	if err != nil {
		http.Error(w, "failed to parse meal text", http.StatusBadGateway)
		return
	}
	edits, adds := splitChanges(changes, req.CurrentItems)
	result := meals.CalculateResponse{Items: []meals.ItemResult{}}
	if len(adds) > 0 {
		result = h.mealService.Calculate(r.Context(), userID, adds)
	}
	if edits == nil {
		edits = []ai.MealChange{}
	}
	json.NewEncoder(w).Encode(ChatMealResponse{
		Parsed:             []ai.ParsedItem{},
		Changes:            edits,
		Result:             result,
		NeedsClarification: needsClarification(result.Items),
	})
}

func (h *Handler) GetGoals(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	g, err := h.goalsRepo.Get(r.Context(), userID)
	if err != nil {
		http.Error(w, "failed to fetch goals", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(g)
}

func (h *Handler) PutGoals(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	var g goals.Goals
	if err := json.NewDecoder(r.Body).Decode(&g); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	for _, m := range g.TrackedMacros {
		if !goals.ValidTrackedMacros[m] {
			http.Error(w, "invalid tracked_macros value: "+m, http.StatusBadRequest)
			return
		}
	}
	g.UserID = userID
	saved, err := h.goalsRepo.Upsert(r.Context(), g)
	if err != nil {
		http.Error(w, "failed to save goals", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(saved)
}
