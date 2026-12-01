package api

import (
	"encoding/base64"
	"math"
	"strings"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/nutrition"
)

func fp(v float64) *float64 { return &v }

func TestDecodeLabelImage_Rejects(t *testing.T) {
	ok := base64.StdEncoding.EncodeToString([]byte{0xff, 0xd8, 0xff})
	big := base64.StdEncoding.EncodeToString(make([]byte, maxLabelImageBytes+1))
	cases := map[string]ChatLabelRequest{
		"heic":         {ImageBase64: ok, MediaType: "image/heic", AmountText: "2"},
		"bad base64":   {ImageBase64: "!!!", MediaType: "image/jpeg", AmountText: "2"},
		"too large":    {ImageBase64: big, MediaType: "image/jpeg", AmountText: "2"},
		"empty amount": {ImageBase64: ok, MediaType: "image/jpeg", AmountText: "  "},
	}
	for name, req := range cases {
		if _, err := decodeLabelImage(req); err == nil {
			t.Errorf("%s: want error", name)
		}
	}
	if img, err := decodeLabelImage(ChatLabelRequest{ImageBase64: ok, MediaType: "image/jpeg", AmountText: "I had 2"}); err != nil || len(img) != 3 {
		t.Errorf("valid jpeg: %v %v", img, err)
	}
}

func matchaLabel(qty float64, unit string) nutrition.Label {
	return nutrition.Label{Name: "Matcha Langue de Chat", Form: nutrition.FormSolid, Basis: "piece", BasisSize: fp(12),
		Calories: 64, Protein: 0.7, Carbs: 6.9, Fat: 3.7, SaltG: fp(0.03), PiecesPerPack: fp(3),
		AmountQuantity: qty, AmountUnit: unit}
}

func TestLabelItemResult_Matcha(t *testing.T) {
	res, err := labelItemResult(matchaLabel(2, "count"))
	if err != nil {
		t.Fatal(err)
	}
	if res.Draft == nil || !strings.Contains(res.Draft.Name, "Matcha") || res.FoodName != res.Draft.Name {
		t.Fatalf("draft: %+v", res)
	}
	if res.Quantity != 24 || res.Unit != "g" || res.Nutrition == nil || math.Abs(res.Nutrition.Calories-128) > 0.05 {
		t.Errorf("result: q=%v unit=%v n=%+v", res.Quantity, res.Unit, res.Nutrition)
	}
	if res.ParsedQuantity != 2 || res.ParsedUnit != "count" {
		t.Errorf("parsed: %v %v", res.ParsedQuantity, res.ParsedUnit)
	}
}

func TestLabelItemResult_AmountNotConvertible(t *testing.T) {
	res, err := labelItemResult(matchaLabel(1, "serving"))
	if err != nil {
		t.Fatal(err)
	}
	if res.Draft == nil || res.Quantity != 0 || res.ErrorKind != "unit_conversion" {
		t.Errorf("result: %+v", res)
	}
}

func TestLabelItemResult_NoBasisSize(t *testing.T) {
	l := matchaLabel(1, "count")
	l.BasisSize = nil
	if _, err := labelItemResult(l); err == nil {
		t.Fatal("want error")
	}
}
