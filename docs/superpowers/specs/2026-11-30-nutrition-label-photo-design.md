# Log a food from a photo of its nutrition label

Date: 2026-11-30
Status: draft, awaiting approval

## Why

When the label is right in front of them, users are too lazy to type its
values or describe the food. A camera button is a fast, familiar input.
It also covers labels the user can't read: the motivating example is a
Japanese matcha langue de chat (お濃茶ラングドシャ「茶の菓」) whose label gives
values **per piece**, no piece weight, and sodium as **salt equivalent**
(食塩相当量 0.03 g).

## Goals

1. A round **camera** button joins mic and keyboard (Today and the Log a
   meal sheet idle bar), order: mic, camera, keyboard.
2. Camera opens the camera, with a "choose from photos" option for labels
   shot earlier.
3. After the photo: a small thumbnail appears in the conversation and the
   app asks "How much did you have?"; the user answers by voice or typing
   ("2 pieces", "half the box", "1 serving"); then it sends.
4. The label is read in any language and the name translated to English.
5. The food lands on the meal card as a normal row with the user's amount.
   If a card is open, it is added to that meal.
6. Works for labels per serving, per piece, or per 100 g/ml; with sodium or
   salt; with or without fiber.
7. Unreadable photo: faint line "Couldn't read a nutrition label in that
   photo", nothing added.

## Non-goals

- Barcode lookup.
- Reading several labels from one photo, or photos of plated food.
- Keeping the photo after the request (not stored anywhere).
- Editing a meal's amount by photo (amount comes from the text line).

## Anti-goals

- The LLM reads numbers off the label and interprets the amount; it never
  does nutrition math. Salt to sodium, per-serving/per-piece to per-100,
  and amount to g/ml are Go code.
- Values the label states must not be replaced by estimates. Only a
  missing piece/serving weight may be estimated (decided: option A).

## Approaches considered

**Missing piece weight** (label per piece, no grams):
- **A. AI estimates the piece weight** (picked). No extra step; amounts in
  pieces stay exact because the estimate cancels out (per-100 = per-piece ×
  100 / w, eaten = n × w). The estimate is visible and editable in the
  values editor.
- B. Ask the user for the weight. Accurate but adds a step, often with
  nothing to weigh.

**Request shape:**
- **1. One request: photo + amount text** (picked). One wait, and the
  model sees the label while reading "half the box" (3 pieces per box →
  1.5 pieces).
- 2. Read label, then send the amount as an edit. Reuses the edit path but
  two waits, and pack-relative amounts would need the pack size threaded
  through anyway.
- (Dropped) On-device OCR + own parsing: fails on Japanese tables and
  "salt equivalent", the case that motivated this.

## Design

### App

- Dependency: `expo-image-picker` (camera + library) and
  `expo-image-manipulator` (resize to max 1600px, JPEG ~0.7, base64).
  Camera/photos permission strings in `app.json`. **Needs a new EAS build**;
  an OTA update can't add native modules. The app must not offer the
  camera button on a build without the module (feature-detect, hide it).
- `InputModeButtons` gains `camera` (Feather `camera`, `colors.surfaceRaised`),
  order mic, camera, keyboard.
- Camera tap shows a small action choice: "Take photo" / "Choose from
  photos" (native action sheet). Cancel returns to idle.
- After a photo: the conversation shows a ~72pt rounded thumbnail as the
  latest message; the large-text prompt reads "How much did you have?";
  the bottom switches to the mic/keyboard pair. The answer (dictated —
  auto-sent as today — or typed + send) is sent **together with the
  photo**. Sheet state keeps the pending photo until sent or the sheet
  closes.
- Request: `POST /chat/label` `{ image_base64, media_type, amount_text }`.
  Response: one `ItemResult` (same shape as `/chat/meal` items) or a
  `{ "error": "no_label" }` 422.
- The result goes through `rowsFromItems` and is appended to the active
  meal's rows (or starts a meal). Message history shows the thumbnail
  followed by the amount text in large text.

### Backend

- `ai.Client.ReadLabel(ctx, image []byte, mediaType, amountText string)
  (LabelReading, error)`, vision model `claude-sonnet-5-5` (same as
  EstimateNutrition), tool `record_label`:
  - `found` (bool) — false when there's no readable nutrition table.
  - `name` (English, translated), `brand` (nullable), `form` solid|liquid.
  - `basis`: `serving` | `piece` | `100` — what the values are per.
  - `basis_size` (g or ml of one serving/piece; null when not printed),
    `basis_size_estimated` (bool) — when null on the label, the model
    estimates it and sets the flag.
  - `calories`, `protein`, `carbs`, `fat`; `fiber` nullable; `sodium_mg`
    nullable; `salt_g` nullable — copied exactly as printed.
  - `pieces_per_pack` nullable, `pack_size` (g/ml) nullable.
  - `amount_quantity`, `amount_unit`: `g | ml | oz | count | serving | pack`
    from the amount text, read against the label ("2" on a per-piece label
    is 2 count).
- Go `nutrition.FromLabel(reading) (Food, quantity float64, error)`:
  - sodium mg = `sodium_mg`, else `salt_g × 1000 / 2.54`, else 0.
  - fiber missing → 0.
  - per-100 = `PerServingToPer100(values, basis_size)` unless basis is 100.
  - `serving_size` = basis_size when basis is serving; `piece_size` =
    basis_size when basis is piece.
  - quantity: `pack` → `pack_size`, else `pieces_per_pack × piece_size`,
    else error; other units through `ToBasis`.
  - Food is a draft (`source: llm`, unsaved), like AI estimates; logging
    saves it the same way. Editing its values makes the user's own copy
    (existing behaviour).
- Handler `POST /chat/label` (auth): decode base64 (reject > 5 MB, media
  types jpeg/png/heic/webp), call `ReadLabel`, `FromLabel`, return the
  `ItemResult` with `draft`, `quantity`, `unit`, `nutrition`. Not found →
  422 `no_label`. Amount conversion failure → row with `error_kind:
  unit_conversion` (existing "set amount" state).

## Testing

- Go: `FromLabel` table tests — the matcha label (per piece, 64 kcal,
  salt 0.03 g → ~12 mg sodium, estimated 12 g piece, "2" → 24 g and
  128 kcal), per-serving with sodium, per-100, pack amount with
  pieces_per_pack and with pack_size, pack with neither → error, missing
  fiber. Live test (gated) on the matcha photo checks name contains
  "matcha", basis piece, calories 64, salt 0.03.
- Handler: bad base64 / too large / not-found paths.
- App: thumbnail-then-amount state as a pure reducer test where possible;
  manual on device for camera, library, permission denial.

## Left to the builder

- Exact thumbnail and button styling within the theme.
- Whether the action sheet uses `ActionSheetIOS` or a small in-app menu.

## Calls made without the user (check these)

- Label-read foods are saved like AI estimates (shared food, source
  `llm`) — the earlier "saved as your own food" in conversation was
  imprecise; editing values still gives the user their own copy.
- Camera button sits in the middle; photo isn't stored.
- Vision model is Sonnet 5.5, matching the estimate path.
