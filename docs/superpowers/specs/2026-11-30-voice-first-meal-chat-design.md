# Voice-first Log a meal, with edits by message

Date: 2026-11-30
Status: approved

## Why

The Today screen's long input bar and the chat-bubble sheet feel clunky
next to the reference the user likes (a voice logger where your words
appear as large plain text and a mic animates while you talk). Logging
should start from a single tap on a mic or keyboard button.

The user also wants to **fix a meal by talking to it**. Real example: "Large
tortilla soup bowl from chick-fil-a" came back with the small cup's
serving, and there was no way to say "make it the large bowl" — every
message today is parsed on its own, so a correction becomes a new food.

## Goals

1. Today screen: the input bar is replaced by two round floating buttons at
   the bottom: **keyboard** and **mic**. Either opens the Log a meal sheet.
2. In the sheet, what the user types or says shows as **large plain text**,
   no speech bubble.
3. **Mic mode:** dictation starts on open; an animated mic shows while the
   user speaks; when they stop talking the text is **sent automatically**.
4. **Keyboard mode:** keyboard opens with a send button; nothing else at
   the bottom.
5. The sheet holds **one meal card that updates**. Every new message either
   adds foods, changes existing ones (amount), or removes them. The user
   logs once.
6. Example must work: after the soup card appears, saying "make the soup
   the large bowl" changes that row's amount to a large-bowl estimate.
7. First-message fix: size words ("large bowl", "small cup") become a gram
   or ml estimate instead of "1 serving".

## Non-goals

- Editing a food's nutrition values by message ("it's 300 kcal") — values
  are still edited with the values chip.
- Changing which food a row is by message. "Actually it was Diet Coke" is
  handled as remove + add.
- Editing a meal after it has been logged.
- A spoken or written assistant reply. The card is the reply.
- The "Guide" button from the reference.

## Anti-goals

- Rows the user didn't mention must not change. A candidate they picked, an
  amount they typed and unsaved draft values all survive an edit message.
- The LLM must not do nutrition math. It returns amounts in the parse
  units (g / ml / oz / count / serving); converting to the food's g/ml and
  all nutrition stays deterministic code.

## Approaches considered

**Card layout:**
- A. **One card that updates** (picked). Edits need one meal to edit, so
  "make it 2 scoops" is never ambiguous; one Log button.
- B. A card per message, as today. Edits would reach into earlier cards;
  confusing which card changed and which Log covers what.

**How edits work:**
- 1. The AI returns the whole updated meal; the backend re-matches every
  food. Simple, but it wipes manual tweaks (picked candidates, typed
  amounts, unsaved values) and re-looks-up everything (slow; repeat AI
  estimates).
- 2. **The AI returns only changes** (picked): add / update amount /
  remove, keyed by row. The app applies them; only added foods are looked
  up. Keeps untouched rows exactly as they were.
- (Dropped) Client-side phrase matching without AI — breaks on natural
  phrasing.

## Design

### Today screen

- Remove the prompt bar (`TodayScreen.tsx` `promptWrap`/`promptBar`).
- Two round floating buttons, 60pt, centred side by side above the bottom
  safe area: mic (left, `colors.white`, Feather `mic`, ink icon) and
  keyboard (right, `colors.surfaceRaised`, Feather `type`). Same order
  wherever the pair appears. Dashboard scroll gets
  bottom padding so the last tiles aren't hidden behind them.
- Keyboard opens the sheet in keyboard mode; mic in mic mode (the existing
  `autoListen` prop becomes `mode: 'keyboard' | 'mic'`).

### Sheet layout (top to bottom)

- Header "Log a meal" + close, and the Breakfast / Lunch / Dinner / Snacks
  chips — unchanged.
- **Conversation:** each sent message as large plain text (Inter Tight
  semibold, ~26pt). Older messages in `colors.textMuted`, the latest in
  `colors.text`. While a message is being processed, a small spinner under
  it.
- **The meal card** (`MealResultCard`, unchanged) under the messages. A
  logged meal shows the existing logged summary; a message sent after
  logging starts a new card (a new meal).
- **Bottom area**, one of three states:
  - *Idle* (after a send, or keyboard dismissed): the same two round
    buttons, smaller (48pt), centred. Tapping either enters that mode.
  - *Keyboard:* the live line in the conversation is a borderless
    multiline `TextInput` styled as the large text, placeholder "What did
    you eat?" in faint large text. A round send button (arrow-up) sits
    bottom-right just above the keyboard. Send dismisses the keyboard and
    goes idle.
  - *Mic:* the live transcript appears as the large text as you speak. An
    animated mic (60pt, orange `colors.accent`) centred at the bottom with
    soft rings that pulse while speech is heard (driven by the recognizer's
    volume events; still during pauses), and "Listening…" under it. Tapping
    the mic stops early and sends what was heard.
- Scroll stays pinned to the bottom as content grows.

### Mic behaviour

- `expo-speech-recognition`, `interimResults: true`, `continuous: false`
  (already used). When recognition ends with non-empty text, send it
  automatically. Empty or error: go idle and show a faint "Didn't catch
  that" line under the conversation.
- Builder confirms the volume event name/shape against the installed
  `expo-speech-recognition` version; if no volume events, pulse whenever
  listening.

### Edits by message — API

`POST /chat/meal` gains an optional field:

```json
{
  "text": "make the soup the large bowl",
  "current_items": [
    { "ref": "r1", "name": "Chick-fil-A Chicken Tortilla Soup", "quantity": 227, "unit": "g",
      "serving_size": 227, "piece_size": null }
  ]
}
```

- `current_items` empty or missing: today's path (parse, match, return
  items). Unchanged response.
- Non-empty: the backend calls a new `ai.Client.EditMeal(text, current)`
  (same model as `ParseMeal`, its own tool). The tool returns `changes`:
  - `{ "op": "add", ...parsed item fields }` — same fields as a parsed item.
  - `{ "op": "update", "ref": "r1", "quantity": 1, "unit": "serving" | "g" | ... }`
    — the new amount in the parse units; size words become a g/ml estimate
    (a large bowl of soup ≈ 425 g).
  - `{ "op": "remove", "ref": "r1" }`.
- The backend matches the `add` items exactly like today and returns:

```json
{ "changes": [ {"op":"update","ref":"r1","quantity":425,"unit":"g"} ],
  "result": { "items": [ /* ItemResults for the adds, in order */ ] } }
```

- Unknown `ref`s are dropped by the backend. Zero changes is a valid
  answer.

### Edits by message — app

- New pure function `applyChanges(rows, changes, addedItems): ResultRow[]`
  in `resultRows.ts`: removes, updates and appends in that order. Update
  converts `quantity` + `unit` to the row's g/ml with a new `toBasis` in
  `nutritionMath.ts` mirroring Go `nutrition.ToBasis` (g/ml same unit,
  oz→g, count×piece_size, serving×serving_size). If conversion fails, the
  row keeps its food and gets the existing "set amount" state.
- Update on a row with no food yet (ambiguous / not found) is ignored.
- If a message produced zero changes, show a faint "Nothing to change —
  try naming the food" line.

### First-message fix

`ParseMeal`'s unit description gains: size words (large/small/bowl/cup/
plate) with no number mean an estimated g or ml amount, not "serving".
Same rule in the `EditMeal` tool.

## Testing

- Go: `EditMeal` tool parsing (fake response → changes); `/chat/meal` with
  `current_items` using a fake AI (adds matched, unknown refs dropped,
  empty `current_items` takes the old path); live test (behind
  `AI_LIVE_TEST`) for the soup example returning an `update` with a g amount
  above the small serving.
- TS (`npm test`): `toBasis` cases incl. errors; `applyChanges` — remove,
  update with conversion, update conversion failure, add appends, untouched
  rows identical (picked candidate, typed amount, draft values kept),
  unknown ref ignored.
- Manual on device: both modes, auto-send on silence, the soup example.

## Left to the builder

- Exact sizes, colours within the theme, animation timing.
- Whether `EditMeal` reuses `ParseMeal`'s item schema by sharing code.
