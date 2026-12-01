import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from 'expo-speech-recognition';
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
import { mealTotal, pickCandidate, rowsFromItems, type ResultRow } from '../resultRows';
import { createInFlight } from '../inFlight';
import { SheetCloseButton } from './AccountButton';
import type { InputMode } from './InputModeButtons';
import { useKeyboardHeight } from '../useKeyboardHeight';

type AssistantEntry = {
  role: 'assistant';
  rows: ResultRow[];
  saved: boolean;
  saving: boolean;
  // Slot the meal was actually logged under, captured at save time.
  savedSlot: Slot | null;
};

type ChatEntry = { role: 'user'; text: string } | AssistantEntry | { role: 'error'; text: string };

// Which row an editor sheet is open for.
type Editing = { entry: number; key: string; kind: 'quantity' | 'values' } | null;

type Props = {
  visible: boolean;
  onClose: () => void;
  onMealSaved: () => void;
  trackedMacros: TrackedMacro[];
  // Which button opened the sheet: mic starts dictation straight away,
  // keyboard focuses the text.
  mode: InputMode;
};

const MIN_INPUT_HEIGHT = 46;
const MAX_INPUT_HEIGHT = 110;

export default function LogMealSheet({ visible, onClose, onMealSaved, trackedMacros, mode }: Props) {
  const autoListen = mode === 'mic';
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [input, setInput] = useState('');
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [slot, setSlot] = useState<Slot>(() => suggestedSlot(new Date()));
  const textInputRef = useRef<TextInput>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const logGuard = useRef(createInFlight()).current;

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => setListening(false));
  useSpeechRecognitionEvent('result', (event) => {
    const transcript = event.results[0]?.transcript;
    if (transcript) setInput(transcript);
  });
  useSpeechRecognitionEvent('error', () => setListening(false));

  async function handleMicPress() {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!result.granted) return;
    ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, continuous: false });
  }

  async function handleSend() {
    const text = input.trim();
    if (!text || sending) return;
    setInput('');
    setEntries((prev) => [...prev, { role: 'user', text }]);
    setSending(true);
    try {
      const response = await chatMeal(text);
      setEntries((prev) => [
        ...prev,
        { role: 'assistant', rows: rowsFromItems(response.result.items), saved: false, saving: false, savedSlot: null },
      ]);
    } catch {
      setEntries((prev) => [...prev, { role: 'error', text: 'Could not reach the server.' }]);
    } finally {
      setSending(false);
    }
  }

  function updateEntry(index: number, fn: (e: AssistantEntry) => AssistantEntry) {
    setEntries((prev) => prev.map((e, i) => (i === index && e.role === 'assistant' ? fn(e) : e)));
  }

  function updateRow(index: number, key: string, fn: (r: ResultRow) => ResultRow) {
    updateEntry(index, (e) => ({ ...e, rows: e.rows.map((r) => (r.key === key ? fn(r) : r)) }));
  }

  async function handleLogMeal(index: number, entry: AssistantEntry) {
    if (!logGuard.start(index)) return; // ignore a double tap while saving
    updateEntry(index, (e) => ({ ...e, saving: true }));
    try {
      const items = entry.rows.map((r) =>
        r.isDraft ? { draft: r.food as Food, quantity: r.quantity } : { food_id: (r.food as Food).id, quantity: r.quantity }
      );
      await saveMeal(items, slot);
      updateEntry(index, (e) => ({ ...e, saved: true, saving: false, savedSlot: slot }));
      onMealSaved();
    } catch {
      updateEntry(index, (e) => ({ ...e, saving: false }));
      setEntries((prev) => [...prev, { role: 'error', text: 'Could not save the meal.' }]);
    } finally {
      logGuard.finish(index);
    }
  }

  const editingEntry = editing ? entries[editing.entry] : undefined;
  const editingRow =
    editing && editingEntry?.role === 'assistant' ? editingEntry.rows.find((r) => r.key === editing.key) ?? null : null;

  function handleClose() {
    setEditing(null);
    if (listening) ExpoSpeechRecognitionModule.stop();
    setEntries([]);
    setInput('');
    setSlot(suggestedSlot(new Date()));
    onClose();
  }

  function handleShow() {
    if (autoListen) handleMicPress();
    else textInputRef.current?.focus();
  }

  const canSend = input.trim().length > 0 && !sending;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose} onShow={handleShow}>
      <Pressable style={styles.backdrop} onPress={handleClose} />
      <View style={[styles.sheet, { top: insets.top + 10, paddingBottom: keyboardHeight }]}>
        <View style={{ flex: 1 }}>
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
            style={{ flex: 1 }}
            contentContainerStyle={styles.chatContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
          >
            {entries.length === 0 && !sending && (
              <Text style={styles.hint}>
                Describe what you ate, like "230g chicken thighs and 150g cooked rice".
              </Text>
            )}
            {entries.map((entry, i) => {
              if (entry.role === 'user') {
                return (
                  <View key={i} style={[styles.bubble, styles.userBubble]}>
                    <Text style={styles.userBubbleText}>{entry.text}</Text>
                  </View>
                );
              }
              if (entry.role === 'error') {
                return (
                  <View key={i} style={[styles.bubble, styles.assistantBubble]}>
                    <Text style={styles.errorText}>{entry.text}</Text>
                  </View>
                );
              }
              if (entry.saved) {
                const total = mealTotal(entry.rows);
                return (
                  <View key={i} style={[styles.bubble, styles.assistantBubble, styles.assistantCard]}>
                    <Text style={styles.savedTotal}>{Math.round(total.calories)} kcal</Text>
                    <NutritionTags nutrition={total} trackedMacros={trackedMacros} size="sm" hideCalories />
                    <View style={styles.savedRow}>
                      <Feather name="check-circle" size={17} color={colors.accent2} />
                      <Text style={styles.savedText}>{entry.savedSlot ? SLOT_LABEL[entry.savedSlot] : 'Meal'} logged</Text>
                    </View>
                  </View>
                );
              }
              return (
                <MealResultCard
                  key={i}
                  rows={entry.rows}
                  trackedMacros={trackedMacros}
                  slotLabel={SLOT_LABEL[slot]}
                  saving={entry.saving}
                  onEditQuantity={(r) => setEditing({ entry: i, key: r.key, kind: 'quantity' })}
                  onEditValues={(r) => setEditing({ entry: i, key: r.key, kind: 'values' })}
                  onRemove={(r) => updateEntry(i, (e) => ({ ...e, rows: e.rows.filter((x) => x.key !== r.key) }))}
                  onPickCandidate={(r: ResultRow, c: Candidate) => updateRow(i, r.key, (row) => pickCandidate(row, c))}
                  onLog={() => handleLogMeal(i, entry)}
                />
              );
            })}
            {sending && (
              <View style={[styles.bubble, styles.assistantBubble]}>
                <ActivityIndicator color={colors.text} />
              </View>
            )}
          </ScrollView>

          <View style={[styles.inputWrap, { paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 12) + 4 }]}>
            <View style={styles.inputRow}>
              <MicButton listening={listening} onPress={handleMicPress} />
              <TextInput
                ref={textInputRef}
                style={styles.textInput}
                value={input}
                onChangeText={setInput}
                placeholder={listening ? 'Listening…' : 'Describe what you ate…'}
                placeholderTextColor={colors.textMuted}
                accessibilityLabel="Describe what you ate"
                multiline
                keyboardAppearance="dark"
              />
              <Pressable
                onPress={handleSend}
                disabled={!canSend}
                accessibilityRole="button"
                accessibilityLabel="Send"
                style={[styles.sendButton, { opacity: canSend ? 1 : 0.35 }]}
              >
                <Feather name="arrow-up" size={19} color={colors.ink} />
              </Pressable>
            </View>
          </View>
        </View>
      </View>
      <QuantityEditorSheet
        row={editing?.kind === 'quantity' ? editingRow : null}
        onClose={() => setEditing(null)}
        onDone={(quantity) => {
          if (editing) updateRow(editing.entry, editing.key, (r) => ({ ...r, quantity, errorKind: undefined }));
          setEditing(null);
        }}
      />
      <ValuesEditorSheet
        row={editing?.kind === 'values' ? editingRow : null}
        trackedMacros={trackedMacros}
        onClose={() => setEditing(null)}
        onSaved={(food) => {
          if (editing) updateRow(editing.entry, editing.key, (r) => ({ ...r, food, isDraft: false, unit: food.unit }));
          setEditing(null);
        }}
      />
    </Modal>
  );
}

// Mic button; while listening it turns orange and an expanding ring pulses
// out behind it.
function MicButton({ listening, onPress }: { listening: boolean; onPress: () => void }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!listening) {
      pulse.stopAnimation();
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(pulse, { toValue: 1, duration: 1300, easing: Easing.out(Easing.ease), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [listening, pulse]);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={listening ? 'Stop listening' : 'Speak your meal'}
      style={[styles.micButton, { backgroundColor: listening ? colors.accent : colors.surfaceRaised }]}
    >
      {listening && (
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.micPulse,
            {
              opacity: pulse.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.5, 0, 0] }),
              transform: [{ scale: pulse.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1.9, 1.9] }) }],
            },
          ]}
        />
      )}
      <Feather name="mic" size={18} color={listening ? colors.ink : colors.text} />
    </Pressable>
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
  chatContent: { paddingHorizontal: 16, paddingVertical: 6, gap: 10 },
  hint: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: colors.textFaint, paddingHorizontal: 4, paddingTop: 4 },
  bubble: { maxWidth: '80%', paddingVertical: 11, paddingHorizontal: 15, borderRadius: radius.card },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.white },
  userBubbleText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.ink },
  assistantBubble: { alignSelf: 'flex-start', backgroundColor: colors.surfaceChat },
  // Meal results hold forms and chips, so they get the full width.
  assistantCard: { maxWidth: '100%', alignSelf: 'stretch', padding: 14 },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger },
  savedTotal: { fontFamily: fonts.extraBold, fontSize: 24, color: colors.text, marginBottom: 6 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14 },
  savedText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.accent2 },
  inputWrap: { paddingHorizontal: 12, paddingTop: 10 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: 29,
    padding: 6,
  },
  micButton: { width: 46, height: 46, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  micPulse: { borderRadius: radius.pill, backgroundColor: colors.accent },
  textInput: {
    flex: 1,
    minHeight: MIN_INPUT_HEIGHT,
    maxHeight: MAX_INPUT_HEIGHT,
    fontFamily: fonts.regular,
    fontSize: 16,
    color: colors.text,
    paddingHorizontal: 4,
    paddingTop: 13,
    paddingBottom: 13,
  },
  sendButton: {
    width: 46,
    height: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
