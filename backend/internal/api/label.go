package api

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/auth"
	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/meals"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

// maxLabelImageBytes caps a decoded label photo. The app sends ~1600px
// JPEGs well under this.
const maxLabelImageBytes = 5 << 20

var labelMediaTypes = map[string]bool{"image/jpeg": true, "image/png": true, "image/webp": true}

type ChatLabelRequest struct {
	ImageBase64 string `json:"image_base64"`
	MediaType   string `json:"media_type"`
	AmountText  string `json:"amount_text"`
}

func decodeLabelImage(req ChatLabelRequest) ([]byte, error) {
	if !labelMediaTypes[req.MediaType] {
		return nil, errors.New("media_type must be image/jpeg, image/png or image/webp")
	}
	if strings.TrimSpace(req.AmountText) == "" {
		return nil, errors.New("amount_text must not be empty")
	}
	if base64.StdEncoding.DecodedLen(len(req.ImageBase64)) > maxLabelImageBytes+2 {
		return nil, errors.New("image too large")
	}
	img, err := base64.StdEncoding.DecodeString(req.ImageBase64)
	if err != nil {
		return nil, errors.New("image_base64 is not valid base64")
	}
	if len(img) > maxLabelImageBytes {
		return nil, errors.New("image too large")
	}
	return img, nil
}

// labelItemResult turns a read label into the same item shape /chat/meal
// returns: an unsaved draft food plus the amount eaten. An amount that
// can't be converted leaves the row in the "set amount" state.
func labelItemResult(l nutrition.Label) (meals.ItemResult, error) {
	food, q, err := nutrition.FromLabel(l)
	if errors.Is(err, nutrition.ErrLabelNoBasisSize) {
		return meals.ItemResult{}, err
	}
	res := meals.ItemResult{
		FoodName:       food.Name,
		Brand:          food.Brand,
		Unit:           food.Unit,
		ParsedQuantity: l.AmountQuantity,
		ParsedUnit:     l.AmountUnit,
		Draft:          &food,
	}
	if err != nil {
		res.Error = err.Error()
		res.ErrorKind = meals.ErrorKindUnitConversion
		return res, nil
	}
	n, err := nutrition.CalculateNutrition(food, q, food.Unit)
	if err != nil {
		return meals.ItemResult{}, err
	}
	res.Quantity = q
	res.Nutrition = &n
	return res, nil
}

// ChatLabel logs a food from a photo of its nutrition label plus the
// user's "how much did you have" text.
func (h *Handler) ChatLabel(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	userID, ok := auth.UserIDFromContext(r.Context())
	if !ok {
		http.Error(w, "unauthenticated", http.StatusUnauthorized)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxLabelImageBytes*4/3+64<<10)
	var req ChatLabelRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request", http.StatusBadRequest)
		return
	}
	img, err := decodeLabelImage(req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	label, err := h.aiClient.ReadLabel(r.Context(), img, req.MediaType, req.AmountText)
	if errors.Is(err, ai.ErrNoLabel) {
		writeNoLabel(w)
		return
	}
	if err != nil {
		http.Error(w, "failed to read label", http.StatusBadGateway)
		return
	}
	res, err := labelItemResult(label)
	if err != nil {
		writeNoLabel(w)
		return
	}
	json.NewEncoder(w).Encode(cookedLabelResult(r.Context(), h.foodService, userID, label, res))
}

// cookedLabeler saves a label as the user's raw food and gives its cooked
// version (foods.Service).
type cookedLabeler interface {
	SaveLabelFood(ctx context.Context, userID int, draft nutrition.Food) (nutrition.Food, error)
	CookedVersion(ctx context.Context, userID int, raw nutrition.Food) (nutrition.Food, error)
}

// cookedLabelResult handles a label (as sold) with an amount weighed
// cooked ("136 g of cooked ground chicken"): the label is saved as the
// user's raw food and the amount goes on its cooked version, as when they
// type "cooked X". Anything that doesn't fit returns res unchanged.
func cookedLabelResult(ctx context.Context, svc cookedLabeler, userID int, l nutrition.Label, res meals.ItemResult) meals.ItemResult {
	if res.Draft == nil || res.ErrorKind != "" || res.Draft.Form != nutrition.FormSolid ||
		l.AmountPreparation == nil || !nutrition.IsCookedWord(*l.AmountPreparation) {
		return res
	}
	raw, err := svc.SaveLabelFood(ctx, userID, *res.Draft)
	if err != nil {
		log.Printf("save label food: %v", err)
		return res
	}
	cooked, err := svc.CookedVersion(ctx, userID, raw)
	if err != nil {
		if !errors.Is(err, foods.ErrNoYield) {
			log.Printf("cooked version of label food %d: %v", raw.ID, err)
		}
		return res
	}
	q, err := nutrition.ToBasis(l.AmountQuantity, l.AmountUnit, cooked)
	if err != nil {
		return res
	}
	n, err := nutrition.CalculateNutrition(cooked, q, cooked.Unit)
	if err != nil {
		return res
	}
	return meals.ItemResult{
		FoodName: cooked.Name, Brand: cooked.Brand, Quantity: q, Unit: cooked.Unit,
		ParsedQuantity: l.AmountQuantity, ParsedUnit: l.AmountUnit, MatchedFood: &cooked, Nutrition: &n,
	}
}

func writeNoLabel(w http.ResponseWriter) {
	w.WriteHeader(http.StatusUnprocessableEntity)
	json.NewEncoder(w).Encode(map[string]string{"error": "no_label"})
}
