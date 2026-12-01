import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { chatMeal, saveMeal } from '../api/client';
import { colors, fonts, radius } from '../theme';
import { SLOT_LABEL, SLOT_ORDER, suggestedSlot } from '../slots';
import type { Candidate, Food, Slot, TrackedMacro } from '../types/api';
import NutritionTags from './NutritionTags';
import MealResultCard from './MealResultCard';
import QuantityEditorSheet from './QuantityEditorSheet';
import ValuesEditorSheet from './ValuesEditorSheet';
import { currentItems, mealTotal, pickCandidate, rowsFromItems, type ResultRow } from '../resultRows';
import { createInFlight } from '../inFlight';
import { applyEditReply, type MealDraft } from '../mealDraft';
import { SheetCloseButton } from './AccountButton';
import InputModeButtons, { type InputMode } from './InputModeButtons';
import ListeningMic from './ListeningMic';
import { useKeyboardHeight } from '../useKeyboardHeight';

type Bottom = 'idle' | InputMode;

// Which row an editor sheet is open for.
type Editing = { meal: number; key: string; kind: 'quantity' | 'values' } | null;

type Props = {
  visible: boolean;
  onClose: () => void;
  onMealSaved: () => void;
  trackedMacros: TrackedMacro[];
  // Which button opened the sheet: mic starts dictation straight away,
  // keyboard focuses the text.
  mode: InputMode;
};

const NOTHING_TO_CHANGE = 'Nothing to change — try naming the food';

export default function LogMealSheet({ visible, onClose, onMealSaved, trackedMacros, mode }: Props) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [meals, setMeals] = useState<MealDraft[]>([]);
  const [bottom, setBottomState] = useState<Bottom>('idle');
  const [draftText, setDraftText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [volume, setVolume] = useState(0);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot>(() => suggestedSlot(new Date()));
  const [editing, setEditing] = useState<Editing>(null);
  const textInputRef = useRef<TextInput>(null);
  const scrollRef = useRef<ScrollView>(null);
  const logGuard = useRef(createInFlight()).current;

  // Refs for values read inside async code and speech callbacks, which can
  // run with a stale render's state.
  const mealsRef = useRef(meals);
  mealsRef.current = meals;
  const bottomRef = useRef<Bottom>('idle');
  const sendingRef = useRef(false);
  // Bumped on close so a reply that arrives later is dropped.
  const sessionRef = useRef(0);
  const transcriptRef = useRef('');
  // The current dictation has already been sent (final result or end).
  const micSentRef = useRef(false);

  function setBottom(b: Bottom) {
    bottomRef.current = b;
    setBottomState(b);
  }

  function updateMeal(index: number, fn: (m: MealDraft) => MealDraft) {
    setMeals((prev) => prev.map((m, i) => (i === index ? fn(m) : m)));
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setNotice(null);
    const session = sessionRef.current;

    const list = mealsRef.current;
    const last = list[list.length - 1];
    const startNew = !last || last.saved;
    const index = startNew ? list.length : list.length - 1;
    const rows = startNew ? [] : last.rows;
    const fresh: MealDraft = { messages: [text], rows: [], started: false, saved: false, saving: false, savedSlot: null };
    setMeals((prev) =>
      startNew ? [...prev, fresh] : prev.map((m, i) => (i === index ? { ...m, messages: [...m.messages, text] } : m))
    );

    try {
      const res = await chatMeal(text, currentItems(rows));
      if (session !== sessionRef.current) return;
      if (rows.length > 0) {
        const changes = res.changes ?? [];
        if (changes.length === 0 && res.result.items.length === 0) setNotice(NOTHING_TO_CHANGE);
        updateMeal(index, (m) => applyEditReply(m, changes, res.result.items));
      } else {
        updateMeal(index, (m) => ({ ...m, rows: rowsFromItems(res.result.items), started: true }));
      }
    } catch {
      if (session === sessionRef.current) setNotice('Could not reach the server.');
    } finally {
      if (session === sessionRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  }

  // --- mic -------------------------------------------------------------

  function finishMic(text: string) {
    micSentRef.current = true;
    setBottom('idle');
    setTranscript('');
    setVolume(0);
    send(text);
  }

  function micStopped() {
    setVolume(0);
    if (bottomRef.current !== 'mic' || micSentRef.current) return;
    const text = transcriptRef.current.trim();
    if (text) {
      finishMic(text);
    } else {
      micSentRef.current = true;
      setBottom('idle');
      setNotice("Didn't catch that");
    }
  }

  useSpeechRecognitionEvent('result', (event) => {
    if (bottomRef.current !== 'mic' || micSentRef.current) return;
    const text = event.results[0]?.transcript ?? '';
    transcriptRef.current = text;
    setTranscript(text);
    if (event.isFinal && text.trim()) finishMic(text);
  });
  useSpeechRecognitionEvent('end', micStopped);
  useSpeechRecognitionEvent('error', micStopped);
  useSpeechRecognitionEvent('volumechange', (event) => {
    // value runs -2..10; below 0 is inaudible.
    setVolume(Math.max(0, Math.min(1, event.value / 8)));
  });

  async function startMic() {
    if (sendingRef.current) return;
    micSentRef.current = false;
    transcriptRef.current = '';
    setTranscript('');
    setNotice(null);
    setBottom('mic');
    const session = sessionRef.current;
    let granted = false;
    try {
      granted = (await ExpoSpeechRecognitionModule.requestPermissionsAsync()).granted;
    } catch {
      granted = false;
    }
    // The sheet was closed (or the mode changed) while the permission
    // prompt was up: don't start the mic behind a hidden sheet.
    if (session !== sessionRef.current || bottomRef.current !== 'mic') return;
    if (!granted) {
      micSentRef.current = true;
      setBottom('idle');
      setNotice('Microphone access is off. Turn it on in Settings.');
      return;
    }
    ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous: false,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
    });
  }

  // --- keyboard --------------------------------------------------------

  function startKeyboard() {
    if (sendingRef.current) return;
    setNotice(null);
    setBottom('keyboard');
    setTimeout(() => textInputRef.current?.focus(), 50);
  }

  function sendTyped() {
    const text = draftText;
    if (!text.trim() || sendingRef.current) return;
    Keyboard.dismiss();
    setDraftText('');
    setBottom('idle');
    send(text);
  }

  function pick(m: InputMode) {
    if (m === 'mic') startMic();
    else startKeyboard();
  }

  // --- logging ---------------------------------------------------------

  async function handleLogMeal(index: number) {
    const meal = mealsRef.current[index];
    if (!meal || !logGuard.start(index)) return; // ignore a double tap while saving
    updateMeal(index, (m) => ({ ...m, saving: true }));
    try {
      const items = meal.rows.map((r) =>
        r.isDraft ? { draft: r.food as Food, quantity: r.quantity } : { food_id: (r.food as Food).id, quantity: r.quantity }
      );
      await saveMeal(items, slot);
      updateMeal(index, (m) => ({ ...m, saved: true, saving: false, savedSlot: slot }));
      onMealSaved();
    } catch {
      updateMeal(index, (m) => ({ ...m, saving: false }));
      setNotice('Could not save the meal.');
    } finally {
      logGuard.finish(index);
    }
  }

  function updateRow(meal: number, key: string, fn: (r: ResultRow) => ResultRow) {
    updateMeal(meal, (m) => ({ ...m, rows: m.rows.map((r) => (r.key === key ? fn(r) : r)) }));
  }

  const editingRow = editing ? meals[editing.meal]?.rows.find((r) => r.key === editing.key) ?? null : null;

  function handleClose() {
    sessionRef.current += 1;
    sendingRef.current = false;
    if (bottomRef.current === 'mic') {
      micSentRef.current = true;
      ExpoSpeechRecognitionModule.abort();
    }
    setBottom('idle');
    setEditing(null);
    setMeals([]);
    setDraftText('');
    setTranscript('');
    setVolume(0);
    setSending(false);
    setNotice(null);
    setSlot(suggestedSlot(new Date()));
    onClose();
  }

  const canSendTyped = draftText.trim().length > 0 && !sending;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose} onShow={() => pick(mode)}>
      <Pressable style={styles.backdrop} onPress={handleClose} />
      <View style={[styles.sheet, { top: insets.top + 10, paddingBottom: keyboardHeight }]}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Log a meal</Text>
          <SheetCloseButton onPress={handleClose} />
        </View>

        <View style={styles.slotRow}>
          {SLOT_ORDER.map((s) => {
            const active = s === slot;
            return (
              <Pressable
                key={s}
                onPress={() => setSlot(s)}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[styles.slotChip, active && styles.slotChipActive]}
              >
                <Text style={[styles.slotChipText, active && styles.slotChipTextActive]}>{SLOT_LABEL[s]}</Text>
              </Pressable>
            );
          })}
        </View>

        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          {meals.map((meal, mi) => (
            <View key={mi} style={styles.meal}>
              {meal.messages.map((text, ti) => {
                const latest = mi === meals.length - 1 && ti === meal.messages.length - 1 && bottom === 'idle';
                return (
                  <Text key={ti} style={[styles.big, !latest && styles.bigOld]}>
                    {text}
                  </Text>
                );
              })}
              {meal.saved ? (
                <View style={styles.loggedCard}>
                  <Text style={styles.savedTotal}>{Math.round(mealTotal(meal.rows).calories)} kcal</Text>
                  <NutritionTags nutrition={mealTotal(meal.rows)} trackedMacros={trackedMacros} size="sm" hideCalories />
                  <View style={styles.savedRow}>
                    <Feather name="check-circle" size={17} color={colors.accent2} />
                    <Text style={styles.savedText}>{meal.savedSlot ? SLOT_LABEL[meal.savedSlot] : 'Meal'} logged</Text>
                  </View>
                </View>
              ) : meal.started ? (
                <MealResultCard
                  rows={meal.rows}
                  trackedMacros={trackedMacros}
                  slotLabel={SLOT_LABEL[slot]}
                  // Log waits for an edit in flight so the saved meal matches the card.
                  saving={meal.saving || sending}
                  onEditQuantity={(r) => setEditing({ meal: mi, key: r.key, kind: 'quantity' })}
                  onEditValues={(r) => setEditing({ meal: mi, key: r.key, kind: 'values' })}
                  onRemove={(r) => updateMeal(mi, (m) => ({ ...m, rows: m.rows.filter((x) => x.key !== r.key) }))}
                  onPickCandidate={(r: ResultRow, c: Candidate) => updateRow(mi, r.key, (row) => pickCandidate(row, c))}
                  onLog={() => handleLogMeal(mi)}
                />
              ) : null}
            </View>
          ))}

          {sending && <ActivityIndicator color={colors.text} style={styles.spinner} />}
          {notice && <Text style={styles.notice}>{notice}</Text>}

          {bottom === 'keyboard' && (
            <TextInput
              ref={textInputRef}
              style={styles.big}
              value={draftText}
              onChangeText={setDraftText}
              onBlur={() => {
                if (!draftText.trim() && bottomRef.current === 'keyboard') setBottom('idle');
              }}
              placeholder="What did you eat?"
              placeholderTextColor={colors.textFaint}
              accessibilityLabel="Describe what you ate"
              multiline
              scrollEnabled={false}
              keyboardAppearance="dark"
            />
          )}
          {bottom === 'mic' && (
            <Text style={[styles.big, !transcript && { color: colors.textFaint }]}>{transcript || 'What did you eat?'}</Text>
          )}
        </ScrollView>

        <View
          style={[
            styles.bottom,
            { paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 12) + 8 },
          ]}
        >
          {bottom === 'idle' && <InputModeButtons size={48} onPick={pick} disabled={sending} />}
          {bottom === 'mic' && <ListeningMic volume={volume} onPress={() => ExpoSpeechRecognitionModule.stop()} />}
          {bottom === 'keyboard' && (
            <View style={styles.sendRow}>
              <Pressable
                onPress={sendTyped}
                disabled={!canSendTyped}
                accessibilityRole="button"
                accessibilityLabel="Send"
                style={[styles.sendButton, { opacity: canSendTyped ? 1 : 0.35 }]}
              >
                <Feather name="arrow-up" size={20} color={colors.ink} />
              </Pressable>
            </View>
          )}
        </View>
      </View>
      <QuantityEditorSheet
        row={editing?.kind === 'quantity' ? editingRow : null}
        onClose={() => setEditing(null)}
        onDone={(quantity) => {
          if (editing) updateRow(editing.meal, editing.key, (r) => ({ ...r, quantity, errorKind: undefined }));
          setEditing(null);
        }}
      />
      <ValuesEditorSheet
        row={editing?.kind === 'values' ? editingRow : null}
        trackedMacros={trackedMacros}
        onClose={() => setEditing(null)}
        onSaved={(food) => {
          if (editing) updateRow(editing.meal, editing.key, (r) => ({ ...r, food, isDraft: false, unit: food.unit }));
          setEditing(null);
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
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
    paddingTop: 16,
    paddingRight: 16,
    paddingBottom: 12,
    paddingLeft: 20,
  },
  headerTitle: { fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -0.4, color: colors.text },
  slotRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 12 },
  slotChip: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.pill, backgroundColor: colors.surface },
  slotChipActive: { backgroundColor: colors.white },
  slotChipText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  slotChipTextActive: { color: colors.ink },
  content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16, gap: 18 },
  meal: { gap: 14 },
  // Messages are large plain text (no bubble); older ones are muted.
  big: { fontFamily: fonts.semiBold, fontSize: 26, lineHeight: 33, letterSpacing: -0.3, color: colors.text, padding: 0 },
  bigOld: { color: colors.textMuted },
  spinner: { alignSelf: 'flex-start' },
  notice: { fontFamily: fonts.regular, fontSize: 14, color: colors.textFaint },
  loggedCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 14 },
  savedTotal: { fontFamily: fonts.extraBold, fontSize: 24, color: colors.text, marginBottom: 6 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14 },
  savedText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.accent2 },
  bottom: { paddingHorizontal: 16, paddingTop: 10, alignItems: 'stretch' },
  sendRow: { flexDirection: 'row', justifyContent: 'flex-end' },
  sendButton: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
