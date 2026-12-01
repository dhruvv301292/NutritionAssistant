# Nutrition Label Photo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Log a food by photographing its nutrition label plus a "how much did you have" line, in any language.

**Architecture:** App sends a resized JPEG + amount text to `POST /chat/label`; `ai.Client.ReadLabel` (Sonnet 5.5 vision) copies the label's numbers into a `nutrition.Label`; deterministic Go `nutrition.FromLabel` converts it to a per-100 draft food and the eaten amount; the handler returns one `meals.ItemResult` that the app appends to the meal card.

**Tech Stack:** Go (anthropic-sdk-go v1.61), Expo SDK 57 (`expo-image-picker`, `expo-image-manipulator`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-nutrition-label-photo-design.md`

## Global Constraints

- The LLM copies numbers as printed and interprets the amount; salt→sodium (`salt_g × 1000 / 2.54`), per-serving/per-piece→per-100, and amount→g/ml are Go code.
- Only a missing serving/piece weight may be estimated (`basis_size_estimated`).
- Button order: mic, camera, keyboard. Camera: Feather `camera`, `colors.surfaceRaised`.
- Copy: "Take photo", "Choose from photos", "How much did you have?", "Couldn't read a nutrition label in that photo".
- Photo resized to max 1600px, JPEG quality 0.7; never stored server-side. Backend accepts `image/jpeg|png|webp`, ≤ 5 MB decoded.
- Vision model `claude-sonnet-5-5`; no forced `tool_choice` (400 on Sonnet 5.5) — `auto` with only the label tool offered and the prompt naming it.
- Draft food `source: "llm"`, unsaved; logging uses the existing draft path.
- Camera button hidden when the native picker module is missing (current installed build).
- DB tests: `TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp"`; never prod.

## Review Focus

1. Label per piece with `pieces_per_pack` but amount "half the box" — expect `pack` × 0.5 → 1.5 pieces (Task 1 test).
2. Amount unit `serving` on a per-piece label with no serving size — expect the "set amount" state, not a crash (Task 1 test: `ErrNoServingSize` surfaces as `unit_conversion`).
3. Model returns `found:true` but `basis_size` null and `basis_size_estimated` false on a non-100 basis — must not divide by zero (Task 1 test: error).
4. Sheet closed while the label request is in flight — late reply dropped (Task 4: reuse `sessionRef`).
5. Camera permission denied — notice, back to idle, no crash (Task 4 manual).

---

### Task 1: `nutrition.Label` + `FromLabel`

**Files:**
- Create: `backend/internal/nutrition/label.go`, `backend/internal/nutrition/label_test.go`

**Interfaces:**
- Produces:
  ```go
  type Label struct {
      Name string; Brand *string; Form string // solid|liquid
      Basis string            // "serving" | "piece" | "100"
      BasisSize *float64      // g or ml of one serving/piece
      BasisSizeEstimated bool
      Calories, Protein, Carbs, Fat float64
      Fiber, SodiumMg, SaltG *float64
      PiecesPerPack, PackSize *float64
      AmountQuantity float64
      AmountUnit string       // g|ml|oz|count|serving|pack
  }
  var ErrLabelNoBasisSize = errors.New("label basis size missing")
  func FromLabel(l Label) (food Food, quantity float64, err error)
  ```
  `food` is per-100 in `UnitForForm(form)`, `Source: "llm"`, `ServingSize`/`PieceSize` set from the basis. `err` is `ErrLabelNoBasisSize` when the food can't be built; an amount that can't be converted returns the food, quantity 0 and the `ToBasis` error (`ErrNoServingSize`, `ErrNoPieceSize`, `ErrUnitMismatch`) or `ErrNoPackSize` (new).

- [ ] **Step 1: Failing tests** (`label_test.go`, table where natural):
  - `TestFromLabel_MatchaPerPiece`: basis piece, size 12 (estimated), 64 kcal, P 0.7, C 6.9, F 3.7, salt 0.03, no fiber/sodium, pieces_per_pack 3, amount 2 count → food per-100 kcal ≈ 533.33, `PieceSize` 12, sodium per-100 ≈ 98.43 (0.03×1000/2.54=11.81 per piece), fiber 0; quantity 24; `CalculateNutrition(food, 24, "g")` kcal ≈ 128.
  - `TestFromLabel_HalfBox`: same label, amount 0.5 pack → quantity 18.
  - `TestFromLabel_PackSize`: basis serving 30 g, pack_size 90, amount 1 pack → 90.
  - `TestFromLabel_PackUnknown`: no pieces_per_pack, no pack_size, amount 1 pack → `errors.Is(err, ErrNoPackSize)`, food returned.
  - `TestFromLabel_PerServingSodium`: basis serving 40 g, sodium_mg 200, amount 1 serving → sodium per-100 500, `ServingSize` 40, quantity 40.
  - `TestFromLabel_Per100`: basis "100", liquid, amount 330 ml → unit ml, values unchanged, quantity 330.
  - `TestFromLabel_ServingOnPieceLabel`: basis piece 12, amount 1 serving → `errors.Is(err, ErrNoServingSize)`, quantity 0.
  - `TestFromLabel_NoBasisSize`: basis piece, size nil → `ErrLabelNoBasisSize`.
- [ ] **Step 2:** `go test ./internal/nutrition -run FromLabel` → FAIL (undefined).
- [ ] **Step 3: Implement** in `label.go` (uses `PerServingToPer100`, `ToBasis`, `UnitForForm`). `pack` → `PackSize`, else `PiecesPerPack × piece size`, times quantity.
- [ ] **Step 4:** `go test ./internal/nutrition` → PASS.
- [ ] **Step 5: Commit** `feat(nutrition): FromLabel converts a read label to a per-100 draft and amount`.

### Task 2: `ai.Client.ReadLabel`

**Files:**
- Create: `backend/internal/ai/label.go`, `backend/internal/ai/label_test.go`
- Modify: `backend/internal/ai/live_test.go`

**Interfaces:**
- Consumes: `nutrition.Label` (Task 1).
- Produces:
  - `var ErrNoLabel = errors.New("no nutrition label in photo")`
  - `func (c *Client) ReadLabel(ctx context.Context, image []byte, mediaType, amountText string) (nutrition.Label, error)`
  - `func decodeLabel(input []byte) (nutrition.Label, error)` — parses the tool input (snake_case JSON: `found, name, brand, form, basis, basis_size, basis_size_estimated, calories, protein, carbs, fat, fiber, sodium_mg, salt_g, pieces_per_pack, pack_size, amount_quantity, amount_unit`); `found:false` → `ErrNoLabel`; unknown `basis`/`amount_unit`/`form` → error.

- [ ] **Step 1: Failing tests:** `TestDecodeLabel_Matcha` (JSON of the matcha reading → fields as in Task 1, `SaltG` 0.03, `Fiber` nil); `TestDecodeLabel_NotFound` → `ErrNoLabel`; `TestDecodeLabel_BadBasis` (`"basis":"slice"`) → error.
- [ ] **Step 2:** `go test ./internal/ai -run DecodeLabel` → FAIL.
- [ ] **Step 3: Implement.** Tool `record_label`; system text: read the nutrition table in any language, translate the product name to English, copy numbers exactly as printed, set `basis` to what the values are per, give `basis_size` from the label or estimate it and set `basis_size_estimated`, report salt in `salt_g` when the label gives salt not sodium, and read the amount text against the label ("2" on a per-piece label is 2 count; "half the box" is 0.5 pack); call `record_label` once. User content: `NewImageBlockBase64(mediaType, base64)` + text `"Amount: " + amountText`. `MaxTokens` 16000; one retry if no tool call.
- [ ] **Step 4:** `go test ./internal/ai` → PASS.
- [ ] **Step 5: Live test** `TestLive_ReadLabelMatcha` (gated by `AI_LIVE_TEST=1`), image from env `LABEL_IMAGE` (skip if unset); expect basis piece, calories 64, `SaltG` 0.03, name contains "matcha" (case-insensitive), amount 2 count for text "I had 2". Run with the scratchpad JPEG of `IMG_8135`.
- [ ] **Step 6: Commit** `feat(ai): ReadLabel reads a nutrition label photo in any language`.

### Task 3: `POST /chat/label`

**Files:**
- Create: `backend/internal/api/label.go`, `backend/internal/api/label_test.go`
- Modify: `backend/cmd/api/main.go` (route in the auth group)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - Request `ChatLabelRequest { ImageBase64 string \`json:"image_base64"\`; MediaType string \`json:"media_type"\`; AmountText string \`json:"amount_text"\` }`
  - Response: `meals.ItemResult` (200), or 422 `{"error":"no_label"}`, 400 for bad input, 502 for AI failure.
  - `func decodeLabelImage(req ChatLabelRequest) ([]byte, error)` — media type in jpeg/png/webp, base64 decodes, ≤ 5 MB, amount text non-empty.
  - `func labelItemResult(l nutrition.Label) meals.ItemResult` — `FromLabel`; `Draft` = food; on amount error: `Quantity` 0, `ErrorKind` `unit_conversion`; else `Quantity`, `Unit` = food unit, `Nutrition` = `CalculateNutrition`. `FoodName` = name, `ParsedQuantity/Unit` = amount fields. `ErrLabelNoBasisSize` → caller returns 422 `no_label`.

- [ ] **Step 1: Failing tests:** `decodeLabelImage` rejects `image/heic`, bad base64, > 5 MB, empty amount; accepts a small JPEG. `labelItemResult` for the matcha label → `Draft.Name`, `Quantity` 24, kcal ≈ 128; serving-on-piece → `ErrorKind` `unit_conversion`, `Draft` non-nil.
- [ ] **Step 2:** `go test ./internal/api -run Label` → FAIL.
- [ ] **Step 3: Implement** handler `ChatLabel` + helpers; register `r.Post("/chat/label", handler.ChatLabel)`. Raise the JSON body limit for this route if one exists.
- [ ] **Step 4:** full backend suite with `TEST_DATABASE_URL` → PASS.
- [ ] **Step 5: Commit** `feat(api): POST /chat/label logs a food from a label photo`.

### Task 4: App — picker, camera button, sheet flow

**Files:**
- Modify: `mobile/package.json` (via `npx expo install expo-image-picker expo-image-manipulator`), `mobile/app.json` (plugin `expo-image-picker` with `cameraPermission` "NutriChat uses the camera to read nutrition labels." and `photosPermission` "NutriChat reads nutrition labels from your photos.")
- Create: `mobile/src/labelPhoto.ts` (picker + resize; `cameraAvailable()`)
- Modify: `mobile/src/components/InputModeButtons.tsx`, `mobile/src/screens/TodayScreen.tsx`, `mobile/src/components/LogMealSheet.tsx`, `mobile/src/api/client.ts`
- Test: `mobile/src/__tests__/labelFlow.test.ts`

**Interfaces:**
- `InputMode = 'keyboard' | 'mic' | 'camera'`; `InputModeButtons` shows camera only when `cameraAvailable()`.
- `cameraAvailable(): boolean` — `requireOptionalNativeModule('ExponentImagePicker') != null`.
- `pickLabelPhoto(source: 'camera' | 'library'): Promise<{ base64: string; uri: string } | null>` — permission request, launch, resize 1600 / 0.7 JPEG via manipulator, null on cancel/denied (throws `'denied'` for permission denial so the sheet can show a notice).
- `chatLabel(imageBase64: string, amountText: string): Promise<ItemResult>` — 422 → throws `NoLabelError`.
- Pure helper in `mobile/src/mealDraft.ts`: `MealDraft.messages` becomes `MealMessage[]` with `type MealMessage = { kind: 'text'; text: string } | { kind: 'photo'; uri: string; amount: string }`; `appendRows(meal: MealDraft, items: ItemResult[]): MealDraft` (sets `started`, appends `rowsFromItems`).

- [ ] **Step 1: Failing test** `labelFlow.test.ts`: `appendRows` on an empty unstarted meal sets `started` and one row with `isDraft` true; on a started meal appends after existing rows and keeps them as the same objects; on a saved meal returns it unchanged.
- [ ] **Step 2:** `npm test` → FAIL; **Step 3:** implement `appendRows` + `MealMessage` (update render to show `photo` messages as a 72pt rounded thumbnail followed by the amount as large text). → PASS.
- [ ] **Step 4:** Install deps, app.json plugin, `labelPhoto.ts`, client `chatLabel`, buttons. Sheet: `camera` mode → `ActionSheetIOS` "Take photo" / "Choose from photos" / Cancel → `pendingPhoto` set → prompt "How much did you have?" with mic/keyboard pair; the next send (typed or dictated) calls `chatLabel` instead of `chatMeal`, under the same `sending`/`sessionRef` guards; `NoLabelError` → notice "Couldn't read a nutrition label in that photo"; denial → notice "Camera access is off. Turn it on in Settings."; close clears `pendingPhoto`.
- [ ] **Step 5:** `npm test` PASS, `npx tsc --noEmit` clean, `npx expo-doctor` no new errors.
- [ ] **Step 6:** Simulator: rebuild dev client (`npx expo run:ios`), choose the matcha JPEG from the library (drag it into the simulator first), say/type "I had 2" → row "Matcha…" ~128 kcal. Screenshot.
- [ ] **Step 7: Commit** `feat(mobile): log a food from a nutrition label photo`.
