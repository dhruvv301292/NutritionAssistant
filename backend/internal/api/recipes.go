package api

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/auth"
	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"github.com/dhruvv301292/nutrichat/internal/recipes"
)

// recipeService is what the recipe handlers need from recipes.Service;
// handler tests fake it.
type recipeService interface {
	Draft(ctx context.Context, userID int, req recipes.DraftRequest) (recipes.DraftResponse, error)
	Save(ctx context.Context, userID int, req recipes.SaveRequest) (recipes.Recipe, error)
	Replace(ctx context.Context, userID, id int, req recipes.SaveRequest) (recipes.Recipe, error)
	Get(ctx context.Context, userID, id int) (recipes.Recipe, error)
	List(ctx context.Context, userID int) ([]recipes.Recipe, error)
	Delete(ctx context.Context, userID, id int) error
}

// labelReader reads a nutrition label photo (ai.Client).
type labelReader interface {
	ReadLabel(ctx context.Context, image []byte, mediaType, amountText string) (nutrition.Label, error)
}

// SetRecipes wires the recipe service; the recipe routes need it.
func (h *Handler) SetRecipes(s recipeService) { h.recipes = s }

func writeJSONError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

// writeRecipeError maps a recipe service error to a status and a message
// the app can show.
func writeRecipeError(w http.ResponseWriter, op string, err error) {
	switch {
	case errors.Is(err, recipes.ErrNotFound):
		writeJSONError(w, http.StatusNotFound, "Recipe not found")
	case errors.Is(err, recipes.ErrTitleTaken):
		writeJSONError(w, http.StatusBadRequest, "You already have a recipe with that name")
	case errors.Is(err, recipes.ErrRecipeInRecipe):
		writeJSONError(w, http.StatusBadRequest, "A recipe can't be an ingredient of another recipe")
	case errors.Is(err, recipes.ErrEmptyRecipe):
		writeJSONError(w, http.StatusBadRequest, "A recipe needs at least one ingredient with an amount")
	case errors.Is(err, recipes.ErrInvalidRecipe):
		writeJSONError(w, http.StatusBadRequest, "That recipe isn't valid. Check the name, ingredients and amounts")
	case errors.Is(err, foods.ErrInvalidValues):
		writeJSONError(w, http.StatusBadRequest, "Some nutrition values aren't valid")
	case errors.Is(err, foods.ErrFoodNotVisible):
		writeJSONError(w, http.StatusBadRequest, "One of the ingredients isn't available")
	default:
		log.Printf("recipes %s: %v", op, err)
		writeJSONError(w, http.StatusInternalServerError, "Something went wrong")
	}
}

// recipeRequest authenticates and decodes a JSON body into dst (nil to
// skip). It writes the error response itself and reports ok=false.
func recipeRequest(w http.ResponseWriter, r *http.Request, dst any) (userID int, ok bool) {
	userID, ok = auth.UserIDFromContext(r.Context())
	if !ok {
		writeJSONError(w, http.StatusUnauthorized, "unauthenticated")
		return 0, false
	}
	if dst != nil {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
			writeJSONError(w, http.StatusBadRequest, "invalid request")
			return 0, false
		}
	}
	return userID, true
}

// recipeIDParam reads the {id} path segment of /recipes/{id}.
func recipeIDParam(r *http.Request) (int, bool) { return mealIDParam(r) }

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

// RecipeLabelResponse is a label photo read as an ingredient food.
type RecipeLabelResponse struct {
	Food  nutrition.Food  `json:"food"`
	Label nutrition.Label `json:"label"`
}

// RecipeLabel reads a nutrition label photo into an unsaved food. The
// amount is irrelevant for a recipe ingredient, so none is asked for.
func (h *Handler) RecipeLabel(w http.ResponseWriter, r *http.Request) {
	if _, ok := auth.UserIDFromContext(r.Context()); !ok {
		writeJSONError(w, http.StatusUnauthorized, "unauthenticated")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxLabelImageBytes*4/3+64<<10)
	var req ChatLabelRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid request")
		return
	}
	req.AmountText = "1 serving"
	img, err := decodeLabelImage(req)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, err.Error())
		return
	}
	label, err := h.labels.ReadLabel(r.Context(), img, req.MediaType, req.AmountText)
	if errors.Is(err, ai.ErrNoLabel) {
		w.Header().Set("Content-Type", "application/json")
		writeNoLabel(w)
		return
	}
	if err != nil {
		log.Printf("recipes label: %v", err)
		writeJSONError(w, http.StatusBadGateway, "failed to read label")
		return
	}
	// The synthetic "1 serving" amount may not convert; that error comes
	// with a built food and is ignored. No food means the label is unusable.
	food, _, err := nutrition.FromLabel(label)
	if err != nil && food.Unit == "" {
		w.Header().Set("Content-Type", "application/json")
		writeNoLabel(w)
		return
	}
	writeJSON(w, http.StatusOK, RecipeLabelResponse{Food: food, Label: label})
}

func (h *Handler) RecipeDraft(w http.ResponseWriter, r *http.Request) {
	var req recipes.DraftRequest
	userID, ok := recipeRequest(w, r, &req)
	if !ok {
		return
	}
	for _, l := range req.Labels {
		if strings.TrimSpace(l.Label) == "" {
			writeJSONError(w, http.StatusBadRequest, "Every label photo needs a name")
			return
		}
	}
	res, err := h.recipes.Draft(r.Context(), userID, req)
	if err != nil {
		writeRecipeError(w, "draft", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handler) CreateRecipe(w http.ResponseWriter, r *http.Request) {
	var req recipes.SaveRequest
	userID, ok := recipeRequest(w, r, &req)
	if !ok {
		return
	}
	rec, err := h.recipes.Save(r.Context(), userID, req)
	if err != nil {
		writeRecipeError(w, "save", err)
		return
	}
	writeJSON(w, http.StatusCreated, rec)
}

func (h *Handler) ListRecipes(w http.ResponseWriter, r *http.Request) {
	userID, ok := recipeRequest(w, r, nil)
	if !ok {
		return
	}
	list, err := h.recipes.List(r.Context(), userID)
	if err != nil {
		writeRecipeError(w, "list", err)
		return
	}
	if list == nil {
		list = []recipes.Recipe{}
	}
	writeJSON(w, http.StatusOK, list)
}

func (h *Handler) GetRecipe(w http.ResponseWriter, r *http.Request) {
	userID, ok := recipeRequest(w, r, nil)
	if !ok {
		return
	}
	id, ok := recipeIDParam(r)
	if !ok {
		writeJSONError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	rec, err := h.recipes.Get(r.Context(), userID, id)
	if err != nil {
		writeRecipeError(w, "get", err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (h *Handler) UpdateRecipe(w http.ResponseWriter, r *http.Request) {
	var req recipes.SaveRequest
	userID, ok := recipeRequest(w, r, &req)
	if !ok {
		return
	}
	id, ok := recipeIDParam(r)
	if !ok {
		writeJSONError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	rec, err := h.recipes.Replace(r.Context(), userID, id, req)
	if err != nil {
		writeRecipeError(w, "replace", err)
		return
	}
	writeJSON(w, http.StatusOK, rec)
}

func (h *Handler) DeleteRecipe(w http.ResponseWriter, r *http.Request) {
	userID, ok := recipeRequest(w, r, nil)
	if !ok {
		return
	}
	id, ok := recipeIDParam(r)
	if !ok {
		writeJSONError(w, http.StatusBadRequest, "invalid recipe id")
		return
	}
	if err := h.recipes.Delete(r.Context(), userID, id); err != nil {
		writeRecipeError(w, "delete", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
