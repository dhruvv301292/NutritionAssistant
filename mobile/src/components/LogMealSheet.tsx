import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  LayoutAnimation,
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
import { chatMeal, createFood, saveMeal } from '../api/client';
import { colors, fonts, radius } from '../theme';
import { SLOT_LABEL, SLOT_ORDER, suggestedSlot } from '../slots';
import type { ChatMealResponse, Nutrition, NutritionEstimate, Slot, TrackedMacro } from '../types/api';
import NutritionTags from './NutritionTags';
import EstimateFoodForm, { needsEstimate } from './EstimateFoodForm';
import { SheetCloseButton } from './AccountButton';

function titleCase(s: string): string {
  return s.replace(/\w\S*/g, (word) => word[0].toUpperCase() + word.slice(1));
}

const GRAMS_PER_OUNCE = 28.3495;

// Mirrors the backend's nutrition.ConvertToGrams — converts a logged
// quantity/unit into whatever basis the estimate is expressed in, trying
// grams_per_unit before falling back to an exact unit match. Returns null
// when the units are genuinely incompatible (no way to convert), same as
// the backend's error case.
function convertToEstimateBasis(quantity: number, unit: string, est: NutritionEstimate): number | null {
  if (est.unit === 'grams') {
    if (unit === 'grams') return quantity;
    if (unit === 'ounces') return quantity * GRAMS_PER_OUNCE;
    if (unit === 'count' && est.grams_per_unit) return quantity * est.grams_per_unit;
    return null;
  }
  if (est.grams_per_unit) {
    if (unit === est.unit) return quantity;
    if (unit === 'grams') return quantity / est.grams_per_unit;
    if (unit === 'ounces') return (quantity * GRAMS_PER_OUNCE) / est.grams_per_unit;
    return null;
  }
  return unit === est.unit ? quantity : null;
}

// Mirrors the backend's nutrition.CalculateNutrition scaling
// (stored_value / unit_quantity * consumed_quantity) so the displayed
// total reflects what will actually be logged — including items still
// pending an estimate, which response.result.total never accounts for
// since it was computed before any estimate existed. Removed items are
// excluded, same as when saving.
function estimateTotal(
  response: ChatMealResponse,
  estimates: Record<number, NutritionEstimate>,
  removed: Set<number>
): Nutrition {
  const total: Nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0 };
  const keys = Object.keys(total) as (keyof Nutrition)[];
  response.result.items.forEach((item, j) => {
    if (removed.has(j)) return;
    if (item.nutrition) {
      if (item.ambiguous) return;
      for (const k of keys) total[k] += item.nutrition[k];
      return;
    }
    const est = estimates[j];
    if (!est || est.unitquantity <= 0) return;
    const converted = convertToEstimateBasis(item.quantity, item.unit, est);
    if (converted == null) return;
    const factor = converted / est.unitquantity;
    for (const k of keys) total[k] += est[k] * factor;
  });
  return total;
}

type ChatEntry =
  | { role: 'user'; text: string }
  | {
      role: 'assistant';
      response: ChatMealResponse;
      saved: boolean;
      saving: boolean;
      // Slot the meal was actually logged under — captured at save time so
      // the confirmation text stays accurate even if the picker changes
      // afterward for the next message.
      savedSlot: Slot | null;
      // Pending edits for items needing an estimate/review, keyed by item
      // index — lets "log this meal" save whatever's currently in each
      // form without a separate per-item save step.
      estimates: Record<number, NutritionEstimate>;
      // Item indices the user explicitly dismissed via the estimate card's
      // cancel button — hidden from the pending list and excluded from
      // both the displayed total and the save, same as an item that was
      // never resolved.
      removed: Set<number>;
    }
  | { role: 'error'; text: string };

type Props = {
  visible: boolean;
  onClose: () => void;
  onMealSaved: () => void;
  trackedMacros: TrackedMacro[];
  // Opened from the mic button on Today: start dictation straight away
  // instead of focusing the text field.
  autoListen?: boolean;
};

const MIN_INPUT_HEIGHT = 46;
const MAX_INPUT_HEIGHT = 110;

export default function LogMealSheet({ visible, onClose, onMealSaved, trackedMacros, autoListen }: Props) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [input, setInput] = useState('');
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [slot, setSlot] = useState<Slot>(() => suggestedSlot(new Date()));
  const textInputRef = useRef<TextInput>(null);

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
        { role: 'assistant', response, saved: false, saving: false, savedSlot: null, estimates: {}, removed: new Set() },
      ]);
    } catch {
      setEntries((prev) => [...prev, { role: 'error', text: 'Could not reach the server.' }]);
    } finally {
      setSending(false);
    }
  }

  function setEntrySaving(index: number, saving: boolean) {
    setEntries((prev) =>
      prev.map((e, i) => (i === index && e.role === 'assistant' ? { ...e, saving } : e))
    );
  }

  // Logging a meal now also confirms and persists any pending
  // (unconfirmed/estimated) items in the same action — no separate "save &
  // add to database" tap required first. Each pending item's current form
  // values (estimates[j], including any edits) are saved via createFood,
  // and the newly-created food's name is what actually gets logged.
  async function handleLogMeal(index: number, entry: Extract<ChatEntry, { role: 'assistant' }>) {
    const { response, estimates } = entry;
    setEntrySaving(index, true);
    try {
      const items: { food_name: string; quantity: number; unit: string; brand?: string }[] = [];
      for (let j = 0; j < response.result.items.length; j++) {
        const item = response.result.items[j];
        if (item.matched_food) {
          if (item.ambiguous) continue;
          items.push({
            food_name: item.matched_food.name,
            quantity: item.quantity,
            unit: item.unit,
            brand: item.matched_food.brand,
          });
          continue;
        }
        const pending = estimates[j];
        if (pending) {
          const created = await createFood(pending);
          items.push({ food_name: created.name, quantity: item.quantity, unit: item.unit, brand: created.brand });
        }
        // Items with neither a matched_food nor a pending estimate (still
        // ambiguous, or a hard error with no estimate form shown) are
        // silently skipped, same as before.
      }
      if (items.length === 0) return;

      await saveMeal(items, slot);
      setEntries((prev) =>
        prev.map((e, i) => (i === index && e.role === 'assistant' ? { ...e, saved: true, savedSlot: slot } : e))
      );
      onMealSaved();
    } catch {
      setEntries((prev) => [...prev, { role: 'error', text: 'Could not save the meal.' }]);
    } finally {
      setEntrySaving(index, false);
    }
  }

  function setItemEstimate(entryIndex: number, itemIndex: number, estimate: NutritionEstimate) {
    setEntries((prev) =>
      prev.map((e, i) =>
        i === entryIndex && e.role === 'assistant'
          ? { ...e, estimates: { ...e.estimates, [itemIndex]: estimate } }
          : e
      )
    );
  }

  // Dismisses an estimate card entirely — the item is dropped from the
  // total and skipped when logging, same as an item that never resolved.
  function removeItem(entryIndex: number, itemIndex: number) {
    setEntries((prev) =>
      prev.map((e, i) => {
        if (i !== entryIndex || e.role !== 'assistant') return e;
        const estimates = { ...e.estimates };
        delete estimates[itemIndex];
        const removed = new Set(e.removed);
        removed.add(itemIndex);
        return { ...e, estimates, removed };
      })
    );
  }

  function handleClose() {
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
              const { response, saved, saving, estimates } = entry;

              function itemDisplayName(item: (typeof response.result.items)[number]): string {
                return (
                  item.matched_food?.name ??
                  (item.brand
                    ? item.food_name
                      ? `${item.brand} ${titleCase(item.food_name)}`
                      : item.brand
                    : titleCase(item.food_name))
                );
              }

              function needsReview(item: (typeof response.result.items)[number]): boolean {
                return Boolean(item.unconfirmed_food || (item.error && needsEstimate(item.error)));
              }

              // Keep each item's original index (needed for estimates[j] /
              // setItemEstimate keying) while splitting into two groups so
              // resolved items always render first, then the reviewable ones
              // — instead of interleaved in whatever order the server
              // returned them.
              const indexed = response.result.items.map((item, j) => ({ item, j }));
              const resolved = indexed.filter(({ item }) => !needsReview(item));
              const pending = indexed.filter(({ item, j }) => needsReview(item) && !entry.removed.has(j));
              const total = estimateTotal(response, estimates, entry.removed);

              return (
                <View key={i} style={[styles.bubble, styles.assistantBubble, styles.assistantCard]}>
                  {resolved.length > 0 && (
                    <>
                      <Text style={styles.assistantIntro}>Here's what I found:</Text>
                      <View style={styles.itemList}>
                        {resolved.map(({ item, j }) => (
                          <View key={j} style={styles.itemRow}>
                            <Text style={styles.itemName}>{itemDisplayName(item)}</Text>
                            {item.error && <Text style={styles.errorText}>{item.error}</Text>}
                            {item.ambiguous && (
                              <Text style={styles.warningText}>
                                Did you mean: {item.candidates?.map((c) => c.name).join(', ')}?
                              </Text>
                            )}
                            {item.nutrition && (
                              <NutritionTags nutrition={item.nutrition} trackedMacros={trackedMacros} size="sm" />
                            )}
                          </View>
                        ))}
                      </View>
                    </>
                  )}
                  {pending.length > 0 && (
                    <>
                      <Text style={[styles.assistantIntro, resolved.length > 0 && { marginTop: 14 }]}>
                        I need a bit more info on some of these:
                      </Text>
                      <View style={styles.itemList}>
                        {pending.map(({ item, j }) => (
                          <View key={j} style={styles.estimateCard}>
                            <View style={styles.estimateCardHeader}>
                              <Text style={styles.itemName}>{itemDisplayName(item)}</Text>
                              <Pressable
                                onPress={() => removeItem(i, j)}
                                hitSlop={8}
                                accessibilityRole="button"
                                accessibilityLabel={`Remove ${itemDisplayName(item)}`}
                              >
                                <Feather name="x" size={16} color={colors.textMuted} />
                              </Pressable>
                            </View>
                            <EstimateFoodForm
                              foodName={item.food_name}
                              brand={item.brand}
                              parsedUnit={item.unit}
                              estimate={estimates[j] ?? null}
                              onEstimateChange={(e) => setItemEstimate(i, j, e)}
                              externalMatch={item.unconfirmed_food}
                              trackedMacros={trackedMacros}
                            />
                          </View>
                        ))}
                      </View>
                    </>
                  )}

                  <View style={styles.totalBlock}>
                    <Text style={styles.totalLabel}>Total</Text>
                    <NutritionTags nutrition={total} trackedMacros={trackedMacros} size="sm" />
                  </View>

                  {saved ? (
                    <View style={styles.savedRow}>
                      <Feather name="check-circle" size={17} color={colors.accent2} />
                      <Text style={styles.savedText}>
                        {entry.savedSlot ? SLOT_LABEL[entry.savedSlot] : 'Meal'} logged
                      </Text>
                    </View>
                  ) : (
                    <Pressable
                      style={[styles.logButton, saving && { opacity: 0.6 }]}
                      onPress={() => handleLogMeal(i, entry)}
                      disabled={saving}
                      accessibilityRole="button"
                    >
                      {saving ? (
                        <ActivityIndicator color={colors.ink} />
                      ) : (
                        <Text style={styles.logButtonText}>Log to {SLOT_LABEL[slot].toLowerCase()}</Text>
                      )}
                    </Pressable>
                  )}
                </View>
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
    </Modal>
  );
}

// Height of the on-screen keyboard (0 when hidden). The sheet is pinned to
// the bottom of the screen, so padding it by exactly this much keeps the
// input bar above the keyboard. KeyboardAvoidingView isn't used because it
// measures the sheet mid slide-in animation and under-shoots.
function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const animate = (duration?: number) =>
      LayoutAnimation.configureNext({
        duration: duration || 250,
        update: { type: LayoutAnimation.Types.keyboard },
      });
    const show = Keyboard.addListener(showEvent, (e) => {
      animate(e.duration);
      setHeight(e.endCoordinates.height);
    });
    const hide = Keyboard.addListener(hideEvent, (e) => {
      animate(e.duration);
      setHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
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
  assistantIntro: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 21, color: colors.text },
  itemList: { gap: 14, marginTop: 10 },
  itemRow: { gap: 7 },
  itemName: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text, flex: 1, marginRight: 8 },
  estimateCard: { backgroundColor: colors.surfaceSunken, borderRadius: 18, padding: 12, gap: 8 },
  estimateCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger },
  warningText: { fontFamily: fonts.regular, fontSize: 13, color: colors.accent },
  totalBlock: {
    gap: 7,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  totalLabel: { fontFamily: fonts.bold, fontSize: 13, color: colors.textMuted },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14 },
  savedText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.accent2 },
  logButton: {
    marginTop: 14,
    backgroundColor: colors.white,
    borderRadius: radius.pill,
    paddingVertical: 13,
    alignItems: 'center',
  },
  logButtonText: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink },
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
