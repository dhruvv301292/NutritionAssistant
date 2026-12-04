import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Animated, Dimensions, Image, Keyboard, Modal, PanResponder, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Pressable from './HapticPressable';
import { haptics } from '../haptics';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { chatLabel, chatMeal, dailySummary, getSuggestions, NoLabelError, saveMeal } from '../api/client';
import { isSuggested, loggedInSlot, toggleSuggestion } from '../suggestions';
import { PhotoPermissionDenied, pickLabelPhoto } from '../labelPhoto';
import { colors, fonts, radius } from '../theme';
import { SLOT_LABEL, SLOT_ORDER, suggestedSlot } from '../slots';
import { backdatedLoggedAt, dateKey, loggingForLabel } from '../dateUtils';
import type { Candidate, Food, MealLog, Slot, Suggestion, SuggestionsResponse, TrackedMacro } from '../types/api';
import NutritionTags from './NutritionTags';
import MealResultCard from './MealResultCard';
import UsualChips from './UsualChips';
import Collapsible from './Collapsible';
import QuantityEditorSheet from './QuantityEditorSheet';
import ValuesEditorSheet from './ValuesEditorSheet';
import { useCookedEditors } from './CookedEditors';
import { isCookedVersion } from '../cooked';
import { currentItems, mealTotal, pickCandidate, rowsFromItems, type ResultRow } from '../resultRows';
import { createInFlight } from '../inFlight';
import { appendRows, applyEditReply, dropLastMessage, removeRow, type MealDraft, type MealMessage } from '../mealDraft';
import { SheetCloseButton } from './AccountButton';
import { GlassFill, glassAvailable } from './Glass';
import InputModeButtons, { type InputMode } from './InputModeButtons';
import ListeningMic from './ListeningMic';
import MealCardSkeleton from './MealCardSkeleton';
import CardTransition from './CardTransition';
import { useKeyboardHeight } from '../useKeyboardHeight';

type Bottom = 'idle' | 'keyboard' | 'mic';

// Which row an editor sheet is open for.
type Editing = { meal: number; key: string; kind: 'quantity' | 'values' } | null;

type Props = {
  visible: boolean;
  onClose: () => void;
  onMealSaved: () => void;
  trackedMacros: TrackedMacro[];
  // Which button opened the sheet: mic starts dictation straight away,
  // keyboard focuses the text; 'idle' shows the input buttons.
  mode: InputMode | 'idle';
  // Past day (YYYY-MM-DD) to log to, from History. Meals are saved to that
  // day without a time; the slot starts on Lunch.
  forDate?: string;
  // Slot to start on (History's empty Lunch/Dinner placeholders).
  forSlot?: Slot;
};

const NOTHING_TO_CHANGE = 'Nothing to change — try naming the food';
const NO_LABEL = "Couldn't read a nutrition label in that photo";

type Photo = { base64: string; uri: string };

const EMPTY_PROMPT_AFTER_LOG = 'Anything else?';
// How many of the user's usual foods the sheet offers.
const USUAL_SHOWN = 3;

export default function LogMealSheet({ visible, onClose, onMealSaved, trackedMacros, mode, forDate, forSlot }: Props) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [meals, setMeals] = useState<MealDraft[]>([]);
  // The user's usual foods per slot, loaded each time the sheet opens.
  const [usual, setUsual] = useState<SuggestionsResponse | null>(null);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    getSuggestions()
      .then((r) => live && setUsual(r))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [visible]);
  // Meals already logged on the day being logged for (shown per slot so
  // the same thing isn't logged twice); reloaded after each save.
  const [dayMeals, setDayMeals] = useState<MealLog[]>([]);
  const [dayVersion, setDayVersion] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    dailySummary(forDate ?? dateKey(new Date()))
      .then((r) => live && setDayMeals(r.meals))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [visible, forDate, dayVersion]);
  const [bottom, setBottomState] = useState<Bottom>('idle');
  const [draftText, setDraftText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [volume, setVolume] = useState(0);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // The meal being discarded: it animates out, then is removed.
  const [leavingMeal, setLeavingMeal] = useState<number | null>(null);
  // A label photo waiting for its "how much did you have" line.
  const [pendingPhoto, setPendingPhotoState] = useState<Photo | null>(null);
  const pendingPhotoRef = useRef<Photo | null>(null);
  const [slot, setSlot] = useState<Slot>(() => suggestedSlot(new Date()));
  // Pick the starting slot as the sheet opens (before it slides in): Lunch
  // for a past day, otherwise the slot for the time of day.
  useEffect(() => {
    if (visible) setSlot(forSlot ?? (forDate ? 'lunch' : suggestedSlot(new Date())));
  }, [visible, forDate, forSlot]);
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

  function setPendingPhoto(p: Photo | null) {
    pendingPhotoRef.current = p;
    setPendingPhotoState(p);
  }

  function setBottom(b: Bottom) {
    bottomRef.current = b;
    setBottomState(b);
  }

  function updateMeal(index: number, fn: (m: MealDraft) => MealDraft) {
    setMeals((prev) => prev.map((m, i) => (i === index ? fn(m) : m)));
  }

  // Adds a message to the active meal (a new meal if the last one was
  // logged) and returns where it went plus the rows it should edit.
  function beginMessage(msg: MealMessage): { index: number; rows: ResultRow[] } {
    const list = mealsRef.current;
    const last = list[list.length - 1];
    const startNew = !last || last.saved;
    const index = startNew ? list.length : list.length - 1;
    const fresh: MealDraft = { messages: [msg], rows: [], started: false, saved: false, saving: false, savedSlot: null };
    setMeals((prev) =>
      startNew ? [...prev, fresh] : prev.map((m, i) => (i === index ? { ...m, messages: [...m.messages, msg] } : m))
    );
    return { index, rows: startNew ? [] : last.rows };
  }

  async function send(raw: string) {
    const text = raw.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setNotice(null);
    const session = sessionRef.current;
    const photo = pendingPhotoRef.current;
    setPendingPhoto(null);

    try {
      if (photo) {
        // The text is the amount for the label photo.
        const { index } = beginMessage({ kind: 'photo', uri: photo.uri, amount: text });
        try {
          const item = await chatLabel(photo.base64, text);
          if (session !== sessionRef.current) return;
          updateMeal(index, (m) => appendRows(m, [item]));
        } catch (e) {
          if (session !== sessionRef.current) return;
          // Nothing is added: take the message back. A failed request keeps
          // the photo so the user can just try the amount again.
          setMeals((prev) => dropLastMessage(prev, index));
          if (!(e instanceof NoLabelError)) setPendingPhoto(photo);
          throw e;
        }
        return;
      }
      const { index, rows } = beginMessage({ kind: 'text', text });
      const res = await chatMeal(text, currentItems(rows));
      if (session !== sessionRef.current) return;
      if (rows.length > 0) {
        const changes = res.changes ?? [];
        if (changes.length === 0 && res.result.items.length === 0) setNotice(NOTHING_TO_CHANGE);
        updateMeal(index, (m) => applyEditReply(m, changes, res.result.items));
      } else {
        updateMeal(index, (m) => ({ ...m, rows: rowsFromItems(res.result.items), started: true }));
      }
    } catch (e) {
      if (session === sessionRef.current) {
        haptics.error();
        setNotice(e instanceof NoLabelError ? NO_LABEL : 'Could not reach the server.');
      }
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
    haptics.thump();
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

  // --- camera ----------------------------------------------------------

  function startCamera() {
    if (sendingRef.current) return;
    setNotice(null);
    ActionSheetIOS.showActionSheetWithOptions(
      { options: ['Take photo', 'Choose from photos', 'Cancel'], cancelButtonIndex: 2 },
      (i) => {
        if (i === 0) takeLabelPhoto('camera');
        else if (i === 1) takeLabelPhoto('library');
      }
    );
  }

  async function takeLabelPhoto(source: 'camera' | 'library') {
    const session = sessionRef.current;
    try {
      const photo = await pickLabelPhoto(source);
      if (photo && session === sessionRef.current) setPendingPhoto(photo);
    } catch (e) {
      if (session !== sessionRef.current) return;
      setNotice(e instanceof PhotoPermissionDenied ? 'Camera access is off. Turn it on in Settings.' : 'Could not open the photo.');
    }
  }

  function pick(m: InputMode) {
    if (m === 'mic') startMic();
    else if (m === 'camera') startCamera();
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
      await saveMeal(items, slot, forDate ? backdatedLoggedAt(forDate) : undefined);
      haptics.success();
      updateMeal(index, (m) => ({ ...m, saved: true, saving: false, savedSlot: slot }));
      onMealSaved();
      setDayVersion((v) => v + 1);
    } catch {
      updateMeal(index, (m) => ({ ...m, saving: false }));
      haptics.error();
      setNotice('Could not save the meal.');
    } finally {
      logGuard.finish(index);
    }
  }

  function updateRow(meal: number, key: string, fn: (r: ResultRow) => ResultRow) {
    updateMeal(meal, (m) => ({ ...m, rows: m.rows.map((r) => (r.key === key ? fn(r) : r)) }));
  }

  const cooked = useCookedEditors<{ meal: number; key: string }>(trackedMacros, (at, food) =>
    updateRow(at.meal, at.key, (r) => ({ ...r, food })),
  );
  const editingRow = editing ? meals[editing.meal]?.rows.find((r) => r.key === editing.key) ?? null : null;

  // Rows of the meal being built (the last one, unless it's been logged).
  const activeMeal = meals.length > 0 && !meals[meals.length - 1].saved ? meals[meals.length - 1] : null;
  const activeRows = activeMeal?.rows ?? [];
  const loggedForSlot = loggedInSlot(dayMeals, slot);
  // The three most-logged foods for this slot (the server sends them
  // most-used first).
  const usualForSlot: Suggestion[] = usual?.eligible ? (usual.slots[slot] ?? []).slice(0, USUAL_SHOWN) : [];
  // The usual-foods section can be folded away; it stays as left between opens.
  const [usualOpen, setUsualOpen] = useState(true);

  // Ticking a usual food adds it to the meal card (starting one if needed);
  // unticking removes it.
  // Locked while the card is being logged or a reply is on its way: a tick
  // then would be dropped or would show a food that was never saved.
  const usualLocked = sending || !!activeMeal?.saving;

  function toggleUsual(s: Suggestion) {
    if (usualLocked) return;
    setMeals((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.saved) {
        const fresh: MealDraft = {
          messages: [],
          rows: toggleSuggestion([], s),
          started: true,
          saved: false,
          saving: false,
          savedSlot: null,
        };
        return [...prev, fresh];
      }
      const rows = toggleSuggestion(last.rows, s);
      if (rows.length === 0 && last.messages.length === 0) return prev.slice(0, -1);
      return [...prev.slice(0, -1), { ...last, rows, started: true }];
    });
  }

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
    setLeavingMeal(null);
    setPendingPhoto(null);
    setUsual(null);
    setSlot(suggestedSlot(new Date()));
    onClose();
  }

  // Pull the sheet down by its top (grab handle, title, slot chips) to
  // close it. The scrolling messages/cards area isn't part of the drag.
  const dragY = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(() => {});
  closeRef.current = handleClose;
  const sheetPan = useRef(
    PanResponder.create({
      // Claim touches that start on the handle or title right away (nothing
      // else would, and iOS then never offers the later moves); buttons in
      // the area still take their own taps first.
      onStartShouldSetPanResponder: () => true,
      // A downward pull that starts on a chip or the close button is taken
      // over once it's clearly a drag.
      onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 120 || g.vy > 0.8) {
          Keyboard.dismiss();
          Animated.timing(dragY, { toValue: Dimensions.get('window').height, duration: 200, useNativeDriver: true }).start(() => {
            closeRef.current();
            dragY.setValue(0);
          });
        } else {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
    })
  ).current;

  // The last meal is logged: the empty field asks for more instead.
  const afterLogged = meals.length > 0 && meals[meals.length - 1].saved && !pendingPhoto;

  const canSendTyped = draftText.trim().length > 0 && !sending;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose} onShow={() => {
        if (mode !== 'idle') pick(mode);
      }}>
      <Pressable style={styles.backdrop} onPress={handleClose} />
      <Animated.View style={[styles.sheet, { top: insets.top, paddingBottom: keyboardHeight, transform: [{ translateY: dragY }] }]}>
        <View {...sheetPan.panHandlers}>
        <View style={styles.grabberArea}>
          <View style={styles.grabber} />
        </View>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Log a meal</Text>
            {forDate && <Text style={styles.headerSub}>{loggingForLabel(forDate)}</Text>}
          </View>
          <SheetCloseButton onPress={handleClose} />
        </View>

        <View style={styles.slotRow}>
          {SLOT_ORDER.map((s) => {
            const active = s === slot;
            return (
              <Pressable
                key={s}
                onPress={() => setSlot(s)}
                haptic="select"
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
                style={[styles.slotChip, active && styles.slotChipActive]}
              >
                <Text style={[styles.slotChipText, active && styles.slotChipTextActive]}>{SLOT_LABEL[s]}</Text>
              </Pressable>
            );
          })}
        </View>
        </View>

        {loggedForSlot.length > 0 && (
          <View style={styles.usual}>
            <Text style={styles.usualTitle}>Already logged for {SLOT_LABEL[slot].toLowerCase()}</Text>
            {loggedForSlot.map((m, i) => (
              <View key={i} style={styles.loggedRow}>
                <Text style={[styles.loggedText, styles.loggedTitle]} numberOfLines={1}>
                  {m.title}
                </Text>
                <Text style={styles.loggedKcal}>{m.calories} kcal</Text>
              </View>
            ))}
          </View>
        )}

        {loggedForSlot.length > 0 && usualForSlot.length > 0 && <View style={styles.divider} />}

        {usualForSlot.length > 0 && (
          <View style={styles.usual}>
            <Pressable
              onPress={() => setUsualOpen((o) => !o)}
              haptic="select"
              accessibilityRole="button"
              accessibilityState={{ expanded: usualOpen }}
              hitSlop={8}
              style={styles.usualHeader}
            >
              <Text style={styles.usualTitle}>Your usual {SLOT_LABEL[slot].toLowerCase()}</Text>
              <Feather name={usualOpen ? 'chevron-up' : 'chevron-down'} size={15} color={colors.textMuted} />
            </Pressable>
            <Collapsible open={usualOpen}>
              <UsualChips
                items={usualForSlot}
                isOn={(id) => isSuggested(activeRows, id)}
                locked={usualLocked}
                onToggle={toggleUsual}
              />
            </Collapsible>
          </View>
        )}

        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        >
          {meals.map((meal, mi) => (
            <CardTransition
              key={mi}
              leaving={leavingMeal === mi}
              onLeft={() => {
                // Drop the card and the messages behind it, then let the user
                // describe the meal again.
                setMeals((prev) => prev.filter((_, i) => i !== mi));
                setLeavingMeal(null);
                setNotice(null);
                startKeyboard();
              }}
            >
            <View style={styles.meal}>
              {meal.messages.map((msg, ti) => {
                const latest =
                  mi === meals.length - 1 && ti === meal.messages.length - 1 && bottom === 'idle' && !pendingPhoto;
                const text = msg.kind === 'text' ? msg.text : msg.amount;
                return (
                  <View key={ti} style={styles.message}>
                    {msg.kind === 'photo' && <Image source={{ uri: msg.uri }} style={styles.thumb} />}
                    <Text style={[styles.big, !latest && styles.bigOld]}>{text}</Text>
                  </View>
                );
              })}
              {meal.saved ? (
                <CardTransition>
                <View style={styles.loggedCard}>
                  <Text style={styles.savedTotal}>{Math.round(mealTotal(meal.rows).calories)} kcal</Text>
                  <NutritionTags nutrition={mealTotal(meal.rows)} trackedMacros={trackedMacros} size="sm" hideCalories />
                  <View style={styles.savedRow}>
                    <Feather name="check-circle" size={17} color={colors.accent2} />
                    <Text style={styles.savedText}>{meal.savedSlot ? SLOT_LABEL[meal.savedSlot] : 'Meal'} logged</Text>
                  </View>
                </View>
                </CardTransition>
              ) : meal.started ? (
                <CardTransition>
                <MealResultCard
                  rows={meal.rows}
                  trackedMacros={trackedMacros}
                  slotLabel={SLOT_LABEL[slot]}
                  // Log waits for an edit in flight so the saved meal matches the card.
                  saving={meal.saving || sending}
                  onEditQuantity={(r) => setEditing({ meal: mi, key: r.key, kind: 'quantity' })}
                  onEditValues={(r) =>
                    r.food && isCookedVersion(r.food)
                      ? cooked.editRawLabel({ meal: mi, key: r.key }, r)
                      : setEditing({ meal: mi, key: r.key, kind: 'values' })
                  }
                  onEditRatio={(r) => r.food && cooked.editRatio({ meal: mi, key: r.key }, r.food)}
                  onRemove={(r) => setMeals((prev) => removeRow(prev, mi, r.key))}
                  onPickCandidate={(r: ResultRow, c: Candidate) => updateRow(mi, r.key, (row) => pickCandidate(row, c))}
                  onLog={() => handleLogMeal(mi)}
                  // Hidden while a reply is on its way (it would land on the
                  // wrong card).
                  onDiscard={
                    sending || leavingMeal !== null ? undefined : () => setLeavingMeal(mi)
                  }
                />
                </CardTransition>
              ) : null}
            </View>
            </CardTransition>
          ))}

          {pendingPhoto && (
            <View style={styles.message}>
              <View style={styles.thumbWrap}>
                <Image source={{ uri: pendingPhoto.uri }} style={styles.thumb} />
                <Pressable
                  onPress={() => setPendingPhoto(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Remove photo"
                  hitSlop={10}
                  style={styles.thumbRemove}
                >
                  <Feather name="x" size={14} color={colors.ink} />
                </Pressable>
              </View>
              {bottom === 'idle' && (
                <Pressable onPress={startKeyboard} haptic={false} accessibilityRole="button" accessibilityLabel="Type how much you had">
                  <Text style={[styles.big, styles.prompt]}>How much did you have?</Text>
                </Pressable>
              )}
            </View>
          )}
          {/* After a meal is logged, the same faint prompt as the empty field
              invites another one; tapping it opens the keyboard there. */}
          {afterLogged && bottom === 'idle' && !sending && (
            <Pressable onPress={startKeyboard} haptic={false} accessibilityRole="button" accessibilityLabel="Add more">
              <Text style={[styles.big, { color: colors.textFaint }]}>{EMPTY_PROMPT_AFTER_LOG}</Text>
            </Pressable>
          )}
          {sending && <MealCardSkeleton />}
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
              placeholder={pendingPhoto ? 'How much did you have?' : afterLogged ? EMPTY_PROMPT_AFTER_LOG : 'What did you eat?'}
              placeholderTextColor={colors.textFaint}
              accessibilityLabel="Describe what you ate"
              multiline
              scrollEnabled={false}
              keyboardAppearance="dark"
            />
          )}
          {bottom === 'mic' && (
            <Text style={[styles.big, !transcript && { color: colors.textFaint }]}>{transcript || (pendingPhoto ? 'How much did you have?' : afterLogged ? EMPTY_PROMPT_AFTER_LOG : 'What did you eat?')}</Text>
          )}
        </ScrollView>

        <View
          style={[
            styles.bottom,
            { paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 12) + 8 },
          ]}
        >
          {bottom === 'idle' && <InputModeButtons size={48} onPick={pick} disabled={sending} camera={!pendingPhoto} />}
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
                <GlassFill fallback={colors.white} interactive borderRadius={24} />
                <Feather name="arrow-up" size={20} color={glassAvailable() ? colors.text : colors.ink} />
              </Pressable>
            </View>
          )}
        </View>
      </Animated.View>
      <QuantityEditorSheet
        row={editing?.kind === 'quantity' ? editingRow : null}
        onClose={() => setEditing(null)}
        onDone={(quantity) => {
          if (editing) updateRow(editing.meal, editing.key, (r) => ({ ...r, quantity, errorKind: undefined, said: undefined }));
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
      {cooked.sheets}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.backdrop },
  // Taller touch area around the small handle bar.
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
  headerSub: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.accent, marginTop: 2 },
  slotRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 12 },
  usual: { paddingHorizontal: 16, paddingBottom: 10, gap: 8 },
  usualHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  usualTitle: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textMuted },
  loggedRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  loggedText: { flex: 1 },
  loggedTitle: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.textFaint, marginHorizontal: 16, marginBottom: 12 },
  loggedKcal: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textMuted },
  slotChip: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.pill, backgroundColor: colors.surface },
  slotChipActive: { backgroundColor: colors.white },
  slotChipText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  slotChipTextActive: { color: colors.ink },
  content: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16, gap: 18 },
  meal: { gap: 14 },
  // Messages are large plain text (no bubble); older ones are muted.
  big: { fontFamily: fonts.semiBold, fontSize: 26, lineHeight: 33, letterSpacing: -0.3, color: colors.text, padding: 0 },
  bigOld: { color: colors.textMuted },
  prompt: { color: colors.textFaint },
  message: { gap: 10 },
  thumb: { width: 72, height: 72, borderRadius: 14, backgroundColor: colors.surface },
  thumbWrap: { width: 72 },
  thumbRemove: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
    alignItems: 'center',
    justifyContent: 'center',
  },
});
