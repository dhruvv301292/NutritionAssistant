# Voice-first Log a meal, with edits by message — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Today input bar with floating mic/keyboard buttons, show messages as large plain text in a one-card meal sheet, auto-send dictation, and let new messages add / change / remove rows on the card.

**Architecture:** Backend `/chat/meal` gains optional `current_items`; when present a new `ai.Client.EditMeal` returns add/update/remove changes, the handler matches only adds and returns `changes` + `result`. The app applies changes with a pure `applyChanges` (deterministic g/ml conversion via `toBasis`), and the sheet is rebuilt around one meal card with idle / keyboard / mic bottom states.

**Tech Stack:** Go (chi, anthropic-sdk-go v1.61), Expo SDK 57 / React Native, `expo-speech-recognition`, `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-30-voice-first-meal-chat-design.md`

## Global Constraints

- The LLM must not do nutrition math: it returns amounts in parse units `g | ml | oz | count | serving`; conversion to the food's g/ml is app code.
- Rows the user didn't mention must not change (picked candidate, typed amount, draft values survive).
- Button order everywhere: **mic left** (`colors.white`, Feather `mic`, ink icon), **keyboard right** (`colors.surfaceRaised`, Feather `type`). Today: 60pt; sheet idle: 48pt.
- Large message text: Inter Tight semibold ~26pt; older messages `colors.textMuted`, latest `colors.text`.
- Copy: placeholder "What did you eat?", "Listening…", "Didn't catch that", "Nothing to change — try naming the food".
- `EditMeal` uses the same model as `ParseMeal` (`anthropic.ModelClaudeHaiku4_5`), forced tool choice like `ParseMeal`.
- Never point DB tests at production. Backend DB tests: `TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp"`.
- Mobile tests: `npm test` in `mobile/`; types: `npx tsc --noEmit`.

## Review Focus

1. Speech `end` arriving before the final `result` — auto-send must send the final transcript, not an interim one or empty text (Task 5: send on `result` with `isFinal`, fall back to last transcript on `end`).
2. Closing the sheet while a request is in flight — a late response must not land in the next session's card (Task 5: session counter guard).
3. Sending while a previous message is still processing — inputs disabled while `sending` (Task 5).
4. Update with `unit: "serving"` / `"count"` on a food without serving/piece size — row keeps its food and shows "set amount" (Task 3 test).
5. Edit message referencing a row the AI invents (`ref` not on the card) — dropped by backend and ignored by app (Tasks 2 and 3 tests).

---

### Task 1: `EditMeal` AI tool + size-word rule

**Files:**
- Modify: `backend/internal/ai/models.go`, `backend/internal/ai/client.go`
- Test: `backend/internal/ai/edit_test.go` (new), `backend/internal/ai/live_test.go`

**Interfaces:**
- Produces:
  - `type CurrentItem struct { Ref string \`json:"ref"\`; Name string \`json:"name"\`; Quantity float64 \`json:"quantity"\`; Unit string \`json:"unit"\`; ServingSize *float64 \`json:"serving_size"\`; PieceSize *float64 \`json:"piece_size"\` }`
  - `type MealChange struct { Op string \`json:"op"\`; Ref string \`json:"ref,omitempty"\`; ParsedItem }` — `Op` is `add|update|remove`; `add` uses Name/Quantity/Unit/Preparation/Brand; `update` uses Ref/Quantity/Unit; `remove` uses Ref.
  - `func (c *Client) EditMeal(ctx context.Context, text string, current []CurrentItem) ([]MealChange, error)`
  - `func decodeMealChanges(input []byte) ([]MealChange, error)` — unmarshals `{"changes":[...]}`, drops entries with unknown `op`, `update`/`remove` without `ref`, `add` without `name`, and `update` with `quantity <= 0`.

- [ ] **Step 1: Write failing tests** in `edit_test.go`:
  - `TestDecodeMealChanges_AllOps`: input with one add (`name:"cookie",quantity:1,unit:"count"`), one update (`ref:"r1",quantity:425,unit:"g"`), one remove (`ref:"r2"`) → 3 changes, fields as given.
  - `TestDecodeMealChanges_DropsInvalid`: `op:"rename"`, update without ref, remove without ref, add with empty name, update with quantity 0 → empty slice, no error.
  - `TestDecodeMealChanges_BadJSON`: `[]byte("{")` → error.
- [ ] **Step 2:** `go test ./internal/ai -run DecodeMealChanges` → FAIL (undefined).
- [ ] **Step 3: Implement** types, `decodeMealChanges`, and `EditMeal`. Tool name `edit_meal`; schema `changes` array of objects with `op` enum, `ref`, and the `ParseMeal` item properties (share the item property map with `ParseMeal` via a helper). The user message is the current items as JSON plus the new text. System text: changes only mention rows the user talks about; amounts use the parse units; refs must come from the list; "it was X not Y" is remove + add. Add the size-word rule to the shared `unit` description: "Size words with no number (large/small/bowl/cup/plate/regular) mean your best estimate of that size in g or ml, not serving."
- [ ] **Step 4:** `go test ./internal/ai` → PASS.
- [ ] **Step 5: Live test** `TestLive_EditMealSoupLarge` (skipped without `AI_LIVE_TEST=1`): current `[{ref:"r1",name:"Chick-fil-A Chicken Tortilla Soup",quantity:227,unit:"g",serving_size:227}]`, text "make the soup the large bowl" → exactly one change, `op=update`, `ref=r1`, unit `g` or `ml`, quantity > 227. Run with `.env` loaded; expect PASS.
- [ ] **Step 6: Commit** `feat(ai): EditMeal tool for add/update/remove changes; size words estimate g/ml`.

### Task 2: `/chat/meal` with `current_items`

**Files:**
- Create: `backend/internal/api/chat_changes.go`, `backend/internal/api/chat_changes_test.go`
- Modify: `backend/internal/api/handlers.go` (`ChatMealRequest`, `ChatMealResponse`, `ChatMeal`)

**Interfaces:**
- Consumes: Task 1 `ai.CurrentItem`, `ai.MealChange`, `EditMeal`.
- Produces:
  - `ChatMealRequest.CurrentItems []ai.CurrentItem \`json:"current_items"\``
  - `ChatMealResponse.Changes []ai.MealChange \`json:"changes,omitempty"\``
  - `func splitChanges(changes []ai.MealChange, current []ai.CurrentItem) (edits []ai.MealChange, adds []meals.ItemRequest)` — `edits` are update/remove whose ref is in `current` (order kept); `adds` are add changes converted like the parse path.

- [ ] **Step 1: Failing tests** in `chat_changes_test.go`:
  - `TestSplitChanges_KeepsKnownRefsAndConvertsAdds`: current refs `r1,r2`; changes update r1, remove r2, add "cookie" 1 count → edits `[update r1, remove r2]`, adds `[{FoodName:"cookie",Quantity:1,Unit:"count"}]`.
  - `TestSplitChanges_DropsUnknownRefs`: update `r9` → edits empty, adds empty.
- [ ] **Step 2:** `go test ./internal/api -run SplitChanges` → FAIL.
- [ ] **Step 3: Implement** `splitChanges`; in `ChatMeal`, when `len(req.CurrentItems) > 0`: call `EditMeal` (502 on error, same message style), `splitChanges`, `Calculate` only when there are adds (otherwise `Result.Items` is an empty slice, not null), respond 200 with `Changes: edits` even when both are empty. Old path unchanged when `current_items` is empty.
- [ ] **Step 4:** `TEST_DATABASE_URL="postgres:///nutrichat_dev?host=/tmp" go test ./... -count=1` → all PASS.
- [ ] **Step 5: Commit** `feat(api): /chat/meal applies edits against current_items`.

### Task 3: App change logic (`toBasis`, `applyChanges`, client)

**Files:**
- Modify: `mobile/src/nutritionMath.ts`, `mobile/src/resultRows.ts`, `mobile/src/types/api.ts`, `mobile/src/api/client.ts`
- Test: `mobile/src/__tests__/nutritionMath.test.ts`, `mobile/src/__tests__/resultRows.test.ts`

**Interfaces:**
- Consumes: Task 2 response shape.
- Produces:
  - types: `CurrentItem = { ref: string; name: string; quantity: number; unit: BasisUnit; serving_size: number | null; piece_size: number | null }`; `MealChange = { op: 'add' | 'update' | 'remove'; ref?: string; name?: string; quantity?: number; unit?: string; preparation?: string | null; brand?: string | null }`; `ChatMealResponse.changes?: MealChange[]`.
  - `toBasis(quantity: number, unit: string, food: Food): number | null` — null on mismatch/missing size/unknown unit; oz uses 28.3495.
  - `currentItems(rows: ResultRow[]): CurrentItem[]` — ref = `row.key`, name = food name or row name.
  - `applyChanges(rows: ResultRow[], changes: MealChange[], added: ItemResult[]): ResultRow[]` — removes, then updates, then appends `rowsFromItems(added)`.
  - `chatMeal(text: string, current?: CurrentItem[]): Promise<ChatMealResponse>` — sends `current_items` only when non-empty.

- [ ] **Step 1: Failing tests.**
  - `toBasis`: `(100,'g',whey)→100`; `(2,'oz',whey)≈56.7`; `(2,'serving',{...whey,serving_size:31})→62`; `(1,'count',{...coke,piece_size:355})→355`; `(1,'serving',whey)→null`; `(100,'ml',whey)→null`; `(1,'cup',whey)→null`.
  - `applyChanges`:
    - remove drops the ref'd row;
    - update `{ref, quantity:425, unit:'g'}` sets quantity 425 and clears `errorKind`;
    - update `{unit:'serving'}` on food without serving size keeps food, quantity 0, `errorKind:'unit_conversion'`;
    - update on a row with `food: null` leaves it unchanged;
    - unknown ref ignored;
    - untouched rows are the same object (`assert.equal(out[i], rows[i])`) — a picked candidate row, a typed amount row and a draft row;
    - added items append after existing rows.
- [ ] **Step 2:** `npm test` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test` → PASS; `npx tsc --noEmit` → clean.
- [ ] **Step 5: Commit** `feat(mobile): apply add/update/remove changes to the meal rows`.

### Task 4: Floating buttons, listening mic, Today screen

**Files:**
- Create: `mobile/src/components/InputModeButtons.tsx`, `mobile/src/components/ListeningMic.tsx`
- Modify: `mobile/src/screens/TodayScreen.tsx`

**Interfaces:**
- Produces:
  - `type InputMode = 'keyboard' | 'mic'` (export from `InputModeButtons.tsx`)
  - `InputModeButtons({ size, onPick }: { size: number; onPick: (mode: InputMode) => void })` — mic left, keyboard right, centred, accessibility labels "Speak your meal" / "Type your meal".
  - `ListeningMic({ volume, onPress }: { volume: number; onPress: () => void })` — 60pt `colors.accent` circle with mic icon; two rings scale/fade with `volume` (0–1, Animated); "Listening…" caption below.
  - `LogMealSheet` prop `autoListen` replaced by `mode: InputMode`.

- [ ] **Step 1:** Build both components (Animated API, no new deps).
- [ ] **Step 2:** Today: remove `promptWrap`/`promptBar`/`promptText` (and `promptText()` helper if unused); render `InputModeButtons size={60}` absolutely positioned at bottom (`bottom: insets.bottom + 12`); scroll content `paddingBottom` ≥ 96. `openSheet(mode)` sets `sheetMode`.
- [ ] **Step 3:** `npx tsc --noEmit` clean (sheet prop change lands with Task 5; until then pass `mode` and accept the prop in the sheet signature only).
- [ ] **Step 4: Commit** `feat(mobile): floating mic and keyboard buttons on Today`.

### Task 5: Rebuild the Log a meal sheet

**Files:**
- Modify: `mobile/src/components/LogMealSheet.tsx`

**Interfaces:**
- Consumes: Task 3 `chatMeal`, `currentItems`, `applyChanges`; Task 4 `InputModeButtons`, `ListeningMic`, `InputMode`.
- State model:
  - `type MealDraft = { messages: string[]; rows: ResultRow[]; started: boolean; saved: boolean; saving: boolean; savedSlot: Slot | null }`
  - `meals: MealDraft[]` (last one is active; a message after `saved` pushes a new draft)
  - `bottom: 'idle' | 'keyboard' | 'mic'`, `draftText`, `transcript`, `volume`, `sending`, `notice: string | null`, `session` ref (number).

- [ ] **Step 1: Conversation render:** for each meal: its messages as large text (older muted), then the card (`MealResultCard` or the existing logged summary) once `started`. Spinner under the last message while `sending`. `notice` as a faint line. Live line: in keyboard mode a borderless multiline `TextInput` with the large style and placeholder "What did you eat?"; in mic mode the `transcript` as large text. ScrollView `onContentSizeChange` → `scrollToEnd`.
- [ ] **Step 2: Send:** `send(text)` — trim; ignore if empty or `sending`; capture `session`; append text to active meal (new meal if last is saved); if active meal has rows → `chatMeal(text, currentItems(rows))` then `applyChanges(rows, res.changes ?? [], res.result.items)`, set notice "Nothing to change — try naming the food" when both are empty; else → `rowsFromItems(res.result.items)`; drop the response if `session` changed. Errors → notice "Could not reach the server.".
- [ ] **Step 3: Modes:** `onShow` enters `mode` prop. Keyboard: focus input; round arrow-up send button bottom-right above keyboard (uses `useKeyboardHeight`); send → `Keyboard.dismiss()`, `bottom='idle'`. Mic: request permission, `start({ lang:'en-US', interimResults:true, continuous:false, volumeChangeEventOptions:{ enabled:true, intervalMillis:100 } })`; `result` updates `transcript`, on `isFinal` send it and go idle; `end` with unsent non-empty transcript sends it, empty → notice "Didn't catch that", idle; `volumechange` maps `value` (−2…10) to 0–1. `ListeningMic` press → `stop()` (final result then sends). Idle: `InputModeButtons size={48}`. All inputs disabled while `sending`.
- [ ] **Step 4: Close:** stop recognition, bump `session`, reset all state. Keep slot chips, editors and Log flow (`logGuard`, `saveMeal`) as they are, now per active meal.
- [ ] **Step 5:** `npm test` PASS; `npx tsc --noEmit` clean.
- [ ] **Step 6: Manual check on simulator** (`npx expo run:ios`): keyboard flow; mic flow auto-sends after silence (simulator mic may be unavailable — then verify on device after OTA); add message ("and a cookie") appends; edit message ("make the soup the large bowl") updates amount; remove message removes; log; message after log starts new card; close mid-request leaves next open clean.
- [ ] **Step 7: Commit** `feat(mobile): voice-first Log a meal sheet with one updating card`.
