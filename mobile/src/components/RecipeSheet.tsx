import { useEffect, useRef, useState } from 'react';
import { Animated, Image, Keyboard, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Pressable from './HapticPressable';
import { haptics } from '../haptics';
import { useDictation } from '../useDictation';
import { useKeyboardHeight } from '../useKeyboardHeight';
import { useSheetDrag } from '../useSheetDrag';
import { deleteRecipe, draftRecipe, saveRecipe, updateRecipe } from '../api/client';
import { fonts, radius, useColors, makeStyles } from '../theme';
import { recipeSaveRequest, type RecipeRow } from '../recipeCard';
import {
  afterReply,
  appendDraft,
  canSaveRecipe,
  cardFromRecipe,
  draftRequest,
  NEW_FLOW,
  pickRecipeCandidate,
  serverMessage,
  servingValue,
  cookedWeightValue,
  setRowQuantity,
  skipRequest,
  type QuestionFlow,
  type RecipeCardState,
} from '../recipeDraft';
import { canSendPhotos, draftLabels } from '../recipeLabels';
import type { DraftRequest, Recipe, TrackedMacro } from '../types/api';
import { SheetCloseButton } from './AccountButton';
import { type InputMode } from './InputModeButtons';
import MealCardSkeleton from './MealCardSkeleton';
import CardTransition from './CardTransition';
import QuantityEditorSheet from './QuantityEditorSheet';
import ValuesEditorSheet from './ValuesEditorSheet';
import { useCookedEditors } from './CookedEditors';
import { isCookedVersion } from '../cooked';
import RecipeCard from './RecipeCard';
import RecipeRatioSheet from './RecipeRatioSheet';
import LabelPhotoStrip, { useLabelPhotos } from './LabelPhotoStrip';
import { DeleteRecipeRow, RecipeInputBar } from './RecipeSheetParts';

type Props = {
  visible: boolean;
  onClose: () => void;
  // A recipe was saved, updated or deleted (the sheet then closes).
  onSaved: () => void;
  // Open this recipe for editing; omitted = a new recipe.
  recipe?: Recipe;
  trackedMacros: TrackedMacro[];
};

type Bottom = 'idle' | 'keyboard' | 'mic';
type Message = { kind: 'user'; text: string; uris: string[] } | { kind: 'question'; text: string };
type Editing = { key: string; kind: 'quantity' | 'values' | 'ratio' } | null;

const PLACEHOLDER = 'e.g. 500g Kirkland ground chicken, 200g Lundberg jasmine rice, 1 tbsp olive oil';
// Shown above the input while a new recipe is still empty.
const INTRO_TITLE = "Tell me what goes into it and I'll work out the nutrition.";
const INTRO_TIPS = [
  'Mention brands and amounts for each ingredient.',
  "Cooking it? Weigh all the food once it's done. That's what makes every serving you log accurate.",
];
const INTRO_FOOTER = "You'll only do this once. After that, just log it by name.";
const MORE_PLACEHOLDER = 'Add an ingredient';
const NOTHING_ADDED = 'Nothing to add — try naming the ingredients';
// An editor sheet slides out before the next one can be shown (iOS can't
// present a modal while another is dismissing).
const SHEET_SWAP_MS = 400;

// Add / edit a recipe: describe it (type, dictate, label photos), answer at
// most one follow-up question, then review and save the recipe card.
export default function RecipeSheet({ visible, onClose, onSaved, recipe, trackedMacros }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [bottom, setBottomState] = useState<Bottom>('idle');
  const [draftText, setDraftText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [flow, setFlowState] = useState<QuestionFlow>(NEW_FLOW);
  const [card, setCardState] = useState<RecipeCardState | null>(null);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const photos = useLabelPhotos(setNotice);
  const textInputRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);

  // Refs for async code and speech callbacks, which can see a stale render.
  const bottomRef = useRef<Bottom>('idle');
  const flowRef = useRef(flow);
  const cardRef = useRef(card);
  const busyRef = useRef(false);
  // Bumped on close so replies that arrive later are dropped.
  const sessionRef = useRef(0);

  function setBottom(b: Bottom) {
    bottomRef.current = b;
    setBottomState(b);
  }
  function setFlow(f: QuestionFlow) {
    flowRef.current = f;
    setFlowState(f);
  }
  function setCard(c: RecipeCardState | null) {
    cardRef.current = c;
    setCardState(c);
  }
  function updateCard(fn: (c: RecipeCardState) => RecipeCardState) {
    if (cardRef.current) setCard(fn(cardRef.current));
  }
  function updateRow(key: string, fn: (r: RecipeRow) => RecipeRow) {
    updateCard((c) => ({ ...c, rows: c.rows.map((r) => (r.key === key ? fn(r) : r)) }));
  }

  // An existing recipe opens on its card.
  useEffect(() => {
    if (visible) setCard(recipe ? cardFromRecipe(recipe) : null);
  }, [visible, recipe]);

  // --- sending ---------------------------------------------------------

  async function sendDraft(req: DraftRequest, message: Message | null, restoreText = '') {
    if (busyRef.current) return;
    busyRef.current = true;
    setSending(true);
    setNotice(null);
    const session = sessionRef.current;
    if (message) setMessages((prev) => [...prev, message]);
    try {
      const res = await draftRecipe(req);
      if (session !== sessionRef.current) return;
      const next = afterReply(flowRef.current, req, res);
      setFlow(next);
      if (message) photos.clear();
      if (next.pending && res.question) {
        setMessages((prev) => [...prev, { kind: 'question', text: res.question! }]);
      } else if (res.ingredients?.length || (res.cooked_weight && cardRef.current)) {
        setCard(appendDraft(cardRef.current, res));
      } else {
        setNotice(NOTHING_ADDED);
      }
    } catch (e) {
      if (session !== sessionRef.current) return;
      haptics.error();
      // Take the message back; its text and photos stay to try again.
      if (message) setMessages((prev) => prev.slice(0, -1));
      if (restoreText) setDraftText(restoreText);
      setNotice(serverMessage(e, 'Could not reach the server.'));
    } finally {
      if (session === sessionRef.current) {
        busyRef.current = false;
        setSending(false);
      }
    }
  }

  const readyLabels = draftLabels(photos.photos);
  const photosOk = canSendPhotos(photos.photos);

  function submit(raw: string) {
    const text = raw.trim();
    if (busyRef.current || (!text && readyLabels.length === 0)) return;
    if (!photosOk) {
      // Keep what was said; the photos need names (or to finish reading).
      setDraftText(text);
      setBottom('keyboard');
      setNotice('Name each label photo first.');
      return;
    }
    const req = draftRequest(flowRef.current, text, readyLabels, cardRef.current !== null);
    const uris = photos.photos.filter((p) => p.status === 'ready').map((p) => p.uri);
    sendDraft(req, { kind: 'user', text, uris }, text);
  }

  function skip() {
    const p = flowRef.current.pending;
    if (p) sendDraft(skipRequest(p), null);
  }

  // --- input modes -----------------------------------------------------

  const dictation = useDictation({
    active: () => bottomRef.current === 'mic',
    onText: (text) => {
      setBottom('idle');
      submit(text);
    },
    onNothing: () => {
      setBottom('idle');
      setNotice("Didn't catch that");
    },
    onDenied: () => {
      setBottom('idle');
      setNotice('Microphone access is off. Turn it on in Settings.');
    },
  });

  function pick(m: InputMode) {
    if (busyRef.current) return;
    setNotice(null);
    // Leaving dictation for another input: drop it without sending; what
    // was heard so far moves into the text field.
    if (bottomRef.current === 'mic' && m !== 'mic') {
      const heard = dictation.transcript.trim();
      dictation.abort();
      if (heard) setDraftText((d) => (d.trim() ? `${d.trim()} ${heard}` : heard));
      setBottom('idle');
    }
    if (m === 'camera') {
      photos.choose();
    } else if (m === 'mic') {
      Keyboard.dismiss();
      setBottom('mic');
      const session = sessionRef.current;
      dictation.start(() => session === sessionRef.current && bottomRef.current === 'mic');
    } else {
      setBottom('keyboard');
      setTimeout(() => textInputRef.current?.focus(), 50);
    }
  }

  function sendTyped() {
    const text = draftText;
    Keyboard.dismiss();
    setDraftText('');
    setBottom('idle');
    submit(text);
  }

  // --- save / delete ---------------------------------------------------

  async function run(action: () => Promise<unknown>, fallback: string) {
    if (busyRef.current) return;
    busyRef.current = true;
    setSaving(true);
    setNotice(null);
    const session = sessionRef.current;
    try {
      await action();
      if (session !== sessionRef.current) return;
      haptics.success();
      onSaved();
      // Slides out with the card still on it, then resets.
      dismiss();
    } catch (e) {
      if (session !== sessionRef.current) return;
      haptics.error();
      setNotice(serverMessage(e, fallback));
    } finally {
      if (session === sessionRef.current) {
        busyRef.current = false;
        setSaving(false);
      }
    }
  }

  function save() {
    const c = cardRef.current;
    if (!c || !canSaveRecipe(c.title, c.rows, servingValue(c))) return;
    const req = recipeSaveRequest(c.title.trim(), c.form, c.rows, servingValue(c), cookedWeightValue(c));
    run(() => (recipe ? updateRecipe(recipe.id, req) : saveRecipe(req)), 'Could not save the recipe.');
  }

  function remove() {
    if (recipe) run(() => deleteRecipe(recipe.id), 'Could not delete the recipe.');
  }

  function handleClose() {
    sessionRef.current += 1;
    busyRef.current = false;
    if (bottomRef.current === 'mic') dictation.abort();
    dictation.clear();
    photos.clear();
    setBottom('idle');
    setDraftText('');
    setMessages([]);
    setFlow(NEW_FLOW);
    setCard(null);
    setSending(false);
    setSaving(false);
    setConfirmDelete(false);
    setNotice(null);
    setEditing(null);
    onClose();
  }

  // Pull the sheet down by its header to close it (as in Log a meal).
  const {
    dragY,
    backdropOpacity,
    modalVisible,
    dismiss,
    panHandlers: sheetPanHandlers,
    bodyPanHandlers,
    listProps,
  } = useSheetDrag(handleClose, visible);

  // An ingredient that is the user's cooked version: its values come from
  // its raw label, edited there (as on the meal card).
  const cooked = useCookedEditors<string>(trackedMacros, (key, food) => updateRow(key, (r) => ({ ...r, food })));

  const busy = sending || saving;
  const editingRow = editing ? card?.rows.find((r) => r.key === editing.key) ?? null : null;
  const placeholder = flow.pending ? 'Your answer' : card ? MORE_PLACEHOLDER : PLACEHOLDER;
  const canSendTyped = (draftText.trim().length > 0 || readyLabels.length > 0) && photosOk && !busy;
  const lastQuestion = flow.pending ? messages.length - 1 : -1;

  return (
    <Modal
      visible={modalVisible}
      animationType="none"
      transparent
      onRequestClose={dismiss}
      // A new recipe opens typing, like Log a meal; editing shows the card.
      onShow={() => {
        if (!recipe) pick('keyboard');
      }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]}>
        <Pressable style={styles.backdrop} onPress={dismiss} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { top: insets.top, paddingBottom: keyboardHeight, transform: [{ translateY: dragY }] }]} {...bodyPanHandlers}>
        <View {...sheetPanHandlers}>
          <View style={styles.grabberArea}>
            <View style={styles.grabber} />
          </View>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{recipe ? 'Edit recipe' : 'Add recipe'}</Text>
            <SheetCloseButton onPress={dismiss} />
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          {...listProps}
          style={{ flex: 1 }}
          contentContainerStyle={[styles.content, styles.contentFill]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onContentSizeChange={(w, h) => {
            listProps.onContentSizeChange(w, h);
            scrollRef.current?.scrollToEnd({ animated: true });
          }}
        >
          {messages.map((m, i) =>
            m.kind === 'question' ? (
              <View key={i} style={styles.question}>
                <Text style={styles.questionText}>{m.text}</Text>
                {i === lastQuestion && (
                  <Pressable onPress={skip} disabled={busy} accessibilityRole="button" style={[styles.skip, busy && { opacity: 0.4 }]}>
                    <Text style={styles.skipText}>Skip — use best guesses</Text>
                  </Pressable>
                )}
              </View>
            ) : (
              <View key={i} style={styles.message}>
                {m.uris.length > 0 && (
                  <View style={styles.thumbs}>
                    {m.uris.map((u) => (
                      <Image key={u} source={{ uri: u }} style={styles.thumb} />
                    ))}
                  </View>
                )}
                {!!m.text && <Text style={[styles.big, i < messages.length - 1 && styles.bigOld]}>{m.text}</Text>}
              </View>
            )
          )}

          {card && (
            <CardTransition>
              <RecipeCard
                card={card}
                trackedMacros={trackedMacros}
                busy={sending}
                saving={saving}
                saveLabel={recipe ? 'Save changes' : 'Save recipe'}
                onTitle={(title) => updateCard((c) => ({ ...c, title }))}
                onForm={(form) => updateCard((c) => ({ ...c, form }))}
                onServing={(serving) => updateCard((c) => ({ ...c, serving }))}
                onCooked={(cooked) => updateCard((c) => ({ ...c, cooked }))}
                onEditQuantity={(r) => setEditing({ key: r.key, kind: 'quantity' })}
                onEditValues={(r) =>
                  r.food && isCookedVersion(r.food) ? cooked.editRawLabel(r.key, r) : setEditing({ key: r.key, kind: 'values' })
                }
                onEditRatio={(r) => setEditing({ key: r.key, kind: 'ratio' })}
                onRemove={(r) => updateCard((c) => ({ ...c, rows: c.rows.filter((x) => x.key !== r.key) }))}
                onPickCandidate={(r, cand) => updateRow(r.key, (row) => pickRecipeCandidate(row, cand))}
                onSave={save}
              />
            </CardTransition>
          )}

          {recipe && card && (
            <DeleteRecipeRow
              confirming={confirmDelete}
              busy={busy}
              deleting={saving}
              onAsk={() => setConfirmDelete(true)}
              onCancel={() => setConfirmDelete(false)}
              onDelete={remove}
            />
          )}

          {sending && <MealCardSkeleton />}
          {notice && <Text style={styles.notice}>{notice}</Text>}

          {!recipe && !card && messages.length === 0 && !sending && (
            <View style={styles.intro}>
              <Text style={styles.introTitle}>{INTRO_TITLE}</Text>
              {INTRO_TIPS.map((t) => (
                <View key={t} style={styles.introTip}>
                  <Text style={styles.introBullet}>•</Text>
                  <Text style={styles.introText}>{t}</Text>
                </View>
              ))}
              <Text style={styles.introFooter}>{INTRO_FOOTER}</Text>
            </View>
          )}
          {!sending && (
            <LabelPhotoStrip
              photos={photos.photos}
              disabled={busy}
              onLabel={photos.setLabel}
              onRemove={photos.remove}
              onRetake={(id) => photos.choose(id)}
            />
          )}
          {bottom === 'keyboard' && (
            <TextInput
              ref={textInputRef}
              style={styles.big}
              value={draftText}
              onChangeText={setDraftText}
              onBlur={() => {
                if (!draftText.trim() && bottomRef.current === 'keyboard') setBottom('idle');
              }}
              placeholder={placeholder}
              placeholderTextColor={colors.textFaint}
              accessibilityLabel="Describe the recipe"
              multiline
              scrollEnabled={false}
              keyboardAppearance={colors.scheme}
            />
          )}
          {bottom === 'mic' && (
            <Text style={[styles.big, !dictation.transcript && { color: colors.textFaint }]}>{dictation.transcript || placeholder}</Text>
          )}
          {bottom === 'idle' && !card && messages.length === 0 && !sending && (
            <Pressable onPress={() => pick('keyboard')} haptic={false} accessibilityRole="button" accessibilityLabel="Describe the recipe">
              <Text style={[styles.big, styles.prompt]}>{PLACEHOLDER}</Text>
            </Pressable>
          )}
          {/* The empty space under the messages: a tap there closes the
              keyboard, or opens it when it's down; and a pull on it drags
              the sheet down like the header (a touch on the list itself
              would be left to iOS). */}
          <Pressable
            style={styles.tapArea}
            haptic={false}
            accessible={false}
            onPress={() => {
              if (keyboardHeight > 0) Keyboard.dismiss();
              else if (bottomRef.current !== 'mic') pick('keyboard');
            }}
          />
        </ScrollView>

        <View style={[styles.bottom, { paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 12) + 8 }]}>
          <RecipeInputBar
            mode={bottom}
            busy={busy}
            canSend={canSendTyped}
            hasPhotos={photos.photos.length > 0}
            volume={dictation.volume}
            onPick={pick}
            onStopMic={dictation.stop}
            onSend={sendTyped}
          />
        </View>
      </Animated.View>

      <QuantityEditorSheet
        row={editing?.kind === 'quantity' ? editingRow : null}
        onClose={() => setEditing(null)}
        onDone={(quantity) => {
          if (editing) updateRow(editing.key, (r) => setRowQuantity(r, quantity));
          setEditing(null);
        }}
        footer={
          editingRow ? (
            <Pressable
              onPress={() => {
                const key = editingRow.key;
                const session = sessionRef.current;
                setEditing(null);
                // Dropped if the sheet was closed in the meantime.
                setTimeout(() => session === sessionRef.current && setEditing({ key, kind: 'ratio' }), SHEET_SWAP_MS);
              }}
              accessibilityRole="button"
              style={styles.ratioLink}
            >
              <Text style={styles.ratioLinkText}>
                {editingRow.cookedYield === null ? 'Set a cooking ratio' : 'Change the cooking ratio'}
              </Text>
            </Pressable>
          ) : null
        }
      />
      <ValuesEditorSheet
        row={editing?.kind === 'values' ? editingRow : null}
        trackedMacros={trackedMacros}
        onClose={() => setEditing(null)}
        // A saved food: today's values save (an edit gives the user their own copy).
        onSaved={(food) => {
          if (editing) updateRow(editing.key, (r) => ({ ...r, food, isDraft: false, unit: food.unit }));
          setEditing(null);
        }}
        // An unsaved draft: changed on the card only; saving the recipe saves it.
        onApply={
          editingRow?.isDraft
            ? (food) => {
                if (editing) updateRow(editing.key, (r) => ({ ...r, food, unit: food.unit, edited: true }));
                setEditing(null);
              }
            : undefined
        }
      />
      <RecipeRatioSheet
        row={editing?.kind === 'ratio' ? editingRow : null}
        onClose={() => setEditing(null)}
        onDone={(cookedYield) => {
          if (editing) updateRow(editing.key, (r) => ({ ...r, cookedYield }));
          setEditing(null);
        }}
      />
      {cooked.sheets}
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  grabberArea: { alignItems: 'center', paddingTop: 8, paddingBottom: 6 },
  grabber: { width: 38, height: 5, borderRadius: 3, backgroundColor: colors.surfaceRaised },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surfaceSunken,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
    paddingRight: 16,
    paddingBottom: 12,
    paddingLeft: 20,
  },
  headerTitle: { fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -0.4, color: colors.text },
  content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16, gap: 18 },
  // The content fills the list so the tap area reaches the bottom.
  contentFill: { flexGrow: 1 },
  tapArea: { flexGrow: 1, minHeight: 60 },
  big: { fontFamily: fonts.semiBold, fontSize: 26, lineHeight: 33, letterSpacing: -0.3, color: colors.text, padding: 0 },
  bigOld: { color: colors.textMuted },
  prompt: { color: colors.textFaint },
  intro: { gap: 8, paddingBottom: 6 },
  introTitle: { fontFamily: fonts.semiBold, fontSize: 16, lineHeight: 21, color: colors.text },
  introTip: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  introBullet: { fontFamily: fonts.semiBold, fontSize: 15, lineHeight: 20, color: colors.textMuted },
  introText: { flex: 1, fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: colors.textMuted },
  introFooter: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 20, color: colors.textMuted },
  message: { gap: 10 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  thumb: { width: 56, height: 56, borderRadius: 12, backgroundColor: colors.surface },
  question: { alignSelf: 'flex-start', maxWidth: '90%', backgroundColor: colors.surfaceChat, borderRadius: 18, padding: 14, gap: 10 },
  questionText: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, color: colors.text },
  skip: { alignSelf: 'flex-start', backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingVertical: 7, paddingHorizontal: 12 },
  skipText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  notice: { fontFamily: fonts.regular, fontSize: 14, color: colors.textFaint },
  ratioLink: { alignItems: 'center', paddingVertical: 10 },
  ratioLinkText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.textMuted },
  bottom: { paddingHorizontal: 16, paddingTop: 10, alignItems: 'stretch' },
}));
