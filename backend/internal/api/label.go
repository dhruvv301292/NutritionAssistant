package api

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/auth"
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
	if _, ok := auth.UserIDFromContext(r.Context()); !ok {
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
	json.NewEncoder(w).Encode(res)
}

func writeNoLabel(w http.ResponseWriter) {
	w.WriteHeader(http.StatusUnprocessableEntity)
	json.NewEncoder(w).Encode(map[string]string{"error": "no_label"})
}
