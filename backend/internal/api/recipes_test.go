package api

import (
	"context"
	"encoding/base64"
	"errors"
	"github.com/dhruvv301292/nutrichat/internal/ai"
	"github.com/dhruvv301292/nutrichat/internal/nutrition"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dhruvv301292/nutrichat/internal/auth"
	"github.com/dhruvv301292/nutrichat/internal/foods"
	"github.com/dhruvv301292/nutrichat/internal/recipes"
	"github.com/go-chi/chi/v5"
)

type fakeRecipes struct {
	err   error
	draft recipes.DraftResponse
	calls int
}

func (f *fakeRecipes) Draft(context.Context, int, recipes.DraftRequest) (recipes.DraftResponse, error) {
	f.calls++
	return f.draft, f.err
}
func (f *fakeRecipes) Save(context.Context, int, recipes.SaveRequest) (recipes.Recipe, error) {
	return recipes.Recipe{}, f.err
}
func (f *fakeRecipes) Replace(context.Context, int, int, recipes.SaveRequest) (recipes.Recipe, error) {
	return recipes.Recipe{}, f.err
}
func (f *fakeRecipes) Get(context.Context, int, int) (recipes.Recipe, error) {
	return recipes.Recipe{}, f.err
}
func (f *fakeRecipes) List(context.Context, int) ([]recipes.Recipe, error) { return nil, f.err }
func (f *fakeRecipes) Delete(context.Context, int, int) error              { return f.err }

func recipeRouter(f *fakeRecipes) (http.Handler, string) {
	signer := auth.NewSigner("test-secret")
	tok, _ := signer.IssueSession(1)
	h := &Handler{}
	h.SetRecipes(f)
	r := chi.NewRouter()
	r.Use(signer.RequireAuth)
	r.Post("/recipes/draft", h.RecipeDraft)
	r.Post("/recipes", h.CreateRecipe)
	r.Get("/recipes", h.ListRecipes)
	r.Get("/recipes/{id}", h.GetRecipe)
	r.Put("/recipes/{id}", h.UpdateRecipe)
	r.Delete("/recipes/{id}", h.DeleteRecipe)
	return r, tok
}

func doRecipe(h http.Handler, tok, method, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestRecipes_Unauthenticated(t *testing.T) {
	h, _ := recipeRouter(&fakeRecipes{})
	if rec := doRecipe(h, "", "GET", "/recipes", ""); rec.Code != 401 {
		t.Fatalf("got %d", rec.Code)
	}
}

func TestRecipes_BadJSON(t *testing.T) {
	h, tok := recipeRouter(&fakeRecipes{})
	if rec := doRecipe(h, tok, "POST", "/recipes", "{nope"); rec.Code != 400 {
		t.Fatalf("got %d", rec.Code)
	}
}

func TestRecipes_ErrorMapping(t *testing.T) {
	cases := []struct {
		err    error
		status int
		body   string
	}{
		{recipes.ErrNotFound, 404, ""},
		{recipes.ErrTitleTaken, 400, `{"error":"You already have a recipe with that name"}` + "\n"},
		{recipes.ErrInvalidRecipe, 400, ""},
		{recipes.ErrRecipeInRecipe, 400, ""},
		{recipes.ErrEmptyRecipe, 400, ""},
		{foods.ErrInvalidValues, 400, ""},
		{foods.ErrFoodNotVisible, 400, `{"error":"One of the ingredients isn't available"}` + "\n"},
		{errors.New("boom"), 500, ""},
	}
	for _, c := range cases {
		h, tok := recipeRouter(&fakeRecipes{err: c.err})
		rec := doRecipe(h, tok, "GET", "/recipes/3", "")
		if rec.Code != c.status || (c.body != "" && rec.Body.String() != c.body) {
			t.Errorf("%v: got %d %q", c.err, rec.Code, rec.Body.String())
		}
	}
}

func TestRecipes_TitleTakenOnSave(t *testing.T) {
	h, tok := recipeRouter(&fakeRecipes{err: recipes.ErrTitleTaken})
	rec := doRecipe(h, tok, "POST", "/recipes", `{"title":"x"}`)
	if rec.Code != 400 || rec.Body.String() != `{"error":"You already have a recipe with that name"}`+"\n" {
		t.Fatalf("got %d %q", rec.Code, rec.Body.String())
	}
}

func TestRecipes_DraftQuestion(t *testing.T) {
	h, tok := recipeRouter(&fakeRecipes{draft: recipes.DraftResponse{Question: "Which brand?"}})
	rec := doRecipe(h, tok, "POST", "/recipes/draft", `{"text":"stew"}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"question":"Which brand?"`) {
		t.Fatalf("got %d %q", rec.Code, rec.Body.String())
	}
}

func TestRecipes_DraftBlankLabelName(t *testing.T) {
	f := &fakeRecipes{}
	h, tok := recipeRouter(f)
	rec := doRecipe(h, tok, "POST", "/recipes/draft", `{"text":"x","labels":[{"label":"  "}]}`)
	if rec.Code != 400 || f.calls != 0 {
		t.Fatalf("got %d calls=%d", rec.Code, f.calls)
	}
}

func TestRecipes_DeleteAndList(t *testing.T) {
	h, tok := recipeRouter(&fakeRecipes{})
	if rec := doRecipe(h, tok, "DELETE", "/recipes/2", ""); rec.Code != 204 {
		t.Fatalf("delete %d", rec.Code)
	}
	rec := doRecipe(h, tok, "GET", "/recipes", "")
	if rec.Code != 200 || strings.TrimSpace(rec.Body.String()) != "[]" {
		t.Fatalf("list %d %q", rec.Code, rec.Body.String())
	}
}

type fakeLabels struct {
	label nutrition.Label
	err   error
}

func (f fakeLabels) ReadLabel(context.Context, []byte, string, string) (nutrition.Label, error) {
	return f.label, f.err
}

func labelRequest(t *testing.T, lr labelReader) *httptest.ResponseRecorder {
	t.Helper()
	signer := auth.NewSigner("test-secret")
	tok, _ := signer.IssueSession(1)
	h := &Handler{labels: lr}
	body := `{"image_base64":"` + base64.StdEncoding.EncodeToString([]byte{0xff, 0xd8, 0xff}) + `","media_type":"image/jpeg"}`
	req := httptest.NewRequest("POST", "/recipes/label", strings.NewReader(body))
	req.Header.Set("Authorization", "Bearer "+tok)
	rec := httptest.NewRecorder()
	signer.RequireAuth(http.HandlerFunc(h.RecipeLabel)).ServeHTTP(rec, req)
	return rec
}

func TestRecipeLabel_Happy(t *testing.T) {
	// "serving" amount can't convert for a piece-basis label; still returns the food.
	rec := labelRequest(t, fakeLabels{label: matchaLabel(1, "serving")})
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "Matcha") {
		t.Fatalf("got %d %q", rec.Code, rec.Body.String())
	}
}

func TestRecipeLabel_Unusable(t *testing.T) {
	l := matchaLabel(1, "serving")
	l.BasisSize = fp(-1) // FromLabel fails with no food
	for name, f := range map[string]fakeLabels{
		"no basis size": {label: l},
		"no label":      {err: ai.ErrNoLabel},
	} {
		rec := labelRequest(t, f)
		if rec.Code != 422 || !strings.Contains(rec.Body.String(), "no_label") {
			t.Errorf("%s: got %d %q", name, rec.Code, rec.Body.String())
		}
	}
}
