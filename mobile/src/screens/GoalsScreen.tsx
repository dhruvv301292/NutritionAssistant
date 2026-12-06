import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Animated, KeyboardAvoidingView, LayoutAnimation, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Pressable from '../components/HapticPressable';
import { haptics } from '../haptics';
import { Feather } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getGoals, listRecipes, putGoals } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import BottomFade from '../components/BottomFade';
import FadingHeader from '../components/FadingHeader';
import ScreenHeader from '../components/ScreenHeader';
import { CALORIES_MACRO, fmtNum, MACROS, type MacroStyle } from '../macros';
import { readFitnessGoalInputs, healthAvailable } from '../fitnessData';
import { fitnessCalorieGoal, fitnessGoalOptions } from '../fitnessGoal';
import { fonts, numberText, radius, useColors, makeStyles } from '../theme';
import type { Goals, Recipe, TrackedMacro } from '../types/api';
import RecipeSheet from '../components/RecipeSheet';
import { recipeServing } from '../recipeListText';
import { useTabBarSpace } from '../tabBarSpace';
import { useCollapseOnScroll, useFloatingAdd } from '../addMeal';
import { GlassFill, glassAvailable } from '../components/Glass';
import { useReduceMotion } from '../useReduceMotion';

type NumericGoalKey = 'calorie_goal' | 'protein_goal' | 'carb_goal' | 'fat_goal' | 'fiber_goal' | 'sodium_goal';

const STEP: Record<NumericGoalKey, number> = {
  calorie_goal: 50,
  protein_goal: 5,
  carb_goal: 10,
  fat_goal: 5,
  fiber_goal: 1,
  sodium_goal: 100,
};

// Stepper taps update the screen immediately; the PUT goes out once taps
// pause, so tapping + five times sends one request (and a slow response
// can't overwrite newer taps).
const SAVE_DELAY_MS = 600;

export default function GoalsScreen({ focused }: { focused: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const [headerHeight, setHeaderHeight] = useState(0);
  const tabBarSpace = useTabBarSpace();
  const { state } = useAuth();
  const [goals, setGoals] = useState<Goals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<Goals | null>(null);
  // Calorie goal offered by "Import from Fitness", waiting for confirmation.
  const [fitnessOffer, setFitnessOffer] = useState<{ moveGoal: number; restingAvg: number; total: number } | null>(null);
  const [importing, setImporting] = useState(false);
  // Custom amount being typed in the Fitness sheet (null = showing the options).
  const [customGoal, setCustomGoal] = useState<string | null>(null);

  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [recipesError, setRecipesError] = useState(false);
  // The recipe sheet. The opened recipe is held here (not read from the list)
  // so refetching the list can't reset the card mid-edit.
  const [recipeSheet, setRecipeSheet] = useState<{ open: boolean; recipe?: Recipe }>({ open: false });
  // The floating button (in App) reads "+ Add recipe" here.
  useFloatingAdd(focused, () => setRecipeSheet({ open: true }));
  const onScroll = useCollapseOnScroll();

  const loadRecipes = useCallback(() => {
    setRecipesError(false);
    listRecipes()
      .then(setRecipes)
      .catch(() => setRecipesError(true));
  }, []);

  const load = useCallback(() => {
    setError(null);
    getGoals()
      .then(setGoals)
      .catch(() => setError('Could not load goals.'));
    loadRecipes();
  }, [loadRecipes]);

  const flush = useCallback(async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    try {
      await putGoals(next);
    } catch {
      setError('Could not save goals.');
    }
  }, []);

  // Load when the tab gains focus; save anything pending when it loses it.
  useEffect(() => {
    if (focused) load();
    else flush();
  }, [focused, load, flush]);

  useEffect(() => () => { flush(); }, [flush]);

  const reduceMotion = useReduceMotion();

  function update(next: Goals) {
    setGoals(next);
    setError(null);
    pending.current = next;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(flush, SAVE_DELAY_MS);
  }

  function adjust(key: NumericGoalKey, delta: number) {
    if (!goals) return;
    update({ ...goals, [key]: Math.max(0, goals[key] + delta) });
  }

  async function importFromFitness() {
    if (importing) return;
    setImporting(true);
    setError(null);
    try {
      const { moveGoal, restingDailyTotals } = await readFitnessGoalInputs(new Date());
      const offer = fitnessCalorieGoal(moveGoal, restingDailyTotals);
      if (offer) setFitnessOffer(offer);
      else setError("Couldn't find resting/Move data in Health. Check Settings › Health › Data Access & Devices › NutriChat.");
    } catch {
      setError("Couldn't find resting/Move data in Health. Check Settings › Health › Data Access & Devices › NutriChat.");
    } finally {
      setImporting(false);
    }
  }

  function applyFitnessGoal(kcal: number) {
    haptics.success();
    if (goals) update({ ...goals, calorie_goal: Math.round(kcal) });
    closeFitnessSheet();
  }

  function closeFitnessSheet() {
    setFitnessOffer(null);
    setCustomGoal(null);
  }

  function toggleMacro(key: TrackedMacro) {
    if (!goals) return;
    // The tile grows open (or folds to its name and switch) and the tiles
    // around it slide into place; its contents fade in or out.
    if (!reduceMotion) {
      LayoutAnimation.configureNext({
        duration: 380,
        create: { type: 'easeInEaseOut', property: 'opacity', duration: 220 },
        update: { type: 'spring', springDamping: 0.72 },
        delete: { type: 'easeInEaseOut', property: 'opacity', duration: 160 },
      });
    }
    const tracked = goals.tracked_macros.includes(key)
      ? goals.tracked_macros.filter((m) => m !== key)
      : [...goals.tracked_macros, key];
    update({ ...goals, tracked_macros: tracked });
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={[styles.scrollContent, { paddingTop: headerHeight, paddingBottom: 100 + tabBarSpace }]}>
          {error && <Text style={styles.errorText}>{error}</Text>}
          {!goals && !error && <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} />}

          {goals && (
            <>
              <View style={styles.grid}>
                <GoalTile
                  label={CALORIES_MACRO.label}
                  kind="Daily target"
                  unit="kcal"
                  value={goals.calorie_goal}
                  style={CALORIES_MACRO.style}
                  fullWidth
                  onDec={() => adjust('calorie_goal', -STEP.calorie_goal)}
                  onInc={() => adjust('calorie_goal', STEP.calorie_goal)}
                  footer={
                    healthAvailable() ? (
                      <Pressable
                        onPress={importFromFitness}
                        disabled={importing}
                        accessibilityRole="button"
                        style={styles.importButton}
                      >
                        {importing ? (
                          <ActivityIndicator color={colors.onContrast} size="small" />
                        ) : (
                          <Feather name="activity" size={15} color={colors.onContrast} />
                        )}
                        <Text style={styles.importText}>Import from Fitness</Text>
                      </Pressable>
                    ) : null
                  }
                />
                {MACROS.map((m) => (
                  <GoalTile
                    key={m.key}
                    label={m.label}
                    kind={m.key === 'sodium' ? 'Daily limit' : 'Daily target'}
                    unit={m.unit}
                    value={goals[m.goalKey]}
                    style={m.style}
                    fullWidth={m.key === 'sodium'}
                    enabled={goals.tracked_macros.includes(m.key)}
                    onToggle={() => toggleMacro(m.key)}
                    onDec={() => adjust(m.goalKey, -STEP[m.goalKey])}
                    onInc={() => adjust(m.goalKey, STEP[m.goalKey])}
                  />
                ))}
              </View>

              <Text style={styles.sectionTitle}>Recipes</Text>
              {recipesError && <Text style={styles.errorText}>Could not load recipes.</Text>}
              {recipes && recipes.length === 0 && <Text style={styles.recipeEmpty}>No recipes yet. Add one you cook often.</Text>}
              {recipes?.map((r) => (
                <Pressable
                  key={r.id}
                  onPress={() => setRecipeSheet({ open: true, recipe: r })}
                  accessibilityRole="button"
                  style={styles.recipeRow}
                >
                  <Text style={styles.recipeTitle} numberOfLines={1}>{r.title}</Text>
                  <RecipeServingLine recipe={r} />
                </Pressable>
              ))}

              {state.status === 'signedIn' && <Text style={styles.accountEmail}>{state.user.email}</Text>}
            </>
          )}
        </ScrollView>

        <Modal visible={!!fitnessOffer} transparent animationType="fade" onRequestClose={closeFitnessSheet}>
          <KeyboardAvoidingView behavior="padding" style={styles.offerBackdrop}>
            {fitnessOffer && (
              <View style={styles.offerCard}>
                <Text style={styles.offerTitle}>Calorie goal from Fitness</Text>
                <Text style={styles.offerMath}>
                  You burn about {fmtNum(fitnessOffer.total)} kcal a day (Move goal {fmtNum(fitnessOffer.moveGoal)} + resting
                  avg {fmtNum(fitnessOffer.restingAvg)}).
                </Text>
                {customGoal === null ? (
                  <>
                    {(() => {
                      const o = fitnessGoalOptions(fitnessOffer.total);
                      const choices: [string, number | null][] = [
                        ["I'm trying to maintain", o.maintain],
                        ["I'm trying to lose weight", o.lose],
                        ["I'm trying to gain weight", o.gain],
                        ['Set custom goal', null],
                      ];
                      return choices.map(([label, kcal]) => (
                        <Pressable
                          key={label}
                          onPress={() => (kcal === null ? setCustomGoal(String(fitnessOffer.total)) : applyFitnessGoal(kcal))}
                          accessibilityRole="button"
                          style={styles.offerOption}
                        >
                          <Text style={styles.offerOptionText}>{label}</Text>
                          {kcal !== null && <Text style={styles.offerOptionKcal}>{fmtNum(kcal)} kcal</Text>}
                        </Pressable>
                      ));
                    })()}
                  </>
                ) : (
                  <View style={styles.customRow}>
                    <TextInput
                      value={customGoal}
                      onChangeText={setCustomGoal}
                      keyboardType="number-pad"
                      keyboardAppearance={colors.scheme}
                      autoFocus
                      selectTextOnFocus
                      accessibilityLabel="Custom calorie goal"
                      style={styles.customInput}
                    />
                    <Text style={styles.offerOptionKcal}>kcal</Text>
                    <Pressable
                      onPress={() => applyFitnessGoal(Number(customGoal))}
                      disabled={!(Number(customGoal) > 0)}
                      accessibilityRole="button"
                      style={[styles.customSave, !(Number(customGoal) > 0) && { opacity: 0.4 }]}
                    >
                      <Text style={styles.offerUseText}>Save</Text>
                    </Pressable>
                  </View>
                )}
                <Pressable onPress={closeFitnessSheet} accessibilityRole="button" style={styles.offerCancel}>
                  <Text style={styles.offerCancelText}>Cancel</Text>
                </Pressable>
              </View>
            )}
          </KeyboardAvoidingView>
        </Modal>

        <BottomFade height={30} even />

        <RecipeSheet
          visible={recipeSheet.open}
          onClose={() => setRecipeSheet((s) => ({ ...s, open: false }))}
          // The sheet slides itself out after a save, then calls onClose.
          onSaved={loadRecipes}
          recipe={recipeSheet.recipe}
          trackedMacros={goals?.tracked_macros ?? []}
        />

        <FadingHeader onHeight={setHeaderHeight}>
          <ScreenHeader title="Plan" subtitle="Goals and recipes" />
        </FadingHeader>
      </View>
    </SafeAreaView>
  );
}

type GoalTileProps = {
  label: string;
  kind: string;
  unit: string;
  value: number;
  style: MacroStyle;
  fullWidth?: boolean;
  // Omit onToggle for goals that can't be switched off (calories).
  enabled?: boolean;
  onToggle?: () => void;
  onDec: () => void;
  onInc: () => void;
  // Extra content under the stepper (the Calories card's Fitness import).
  footer?: ReactNode;
};

function GoalTile({ label, kind, unit, value, style: s, fullWidth, enabled = true, onToggle, onDec, onInc, footer }: GoalTileProps) {
  const colors = useColors();
  const styles = useStyles();
  const on = enabled;
  // Enabled tiles are a dark shade of the macro's colour, with the full
  // colour on the outline and buttons and a lighter tint for text so it
  // stays readable on the dark fill. Disabled tiles are flat grey.
  const accent = s.chip;
  // Calories (the only goal without a toggle) stays a solid white tile.
  const solid = !onToggle;
  // On the light theme the shade is a pale tint with darker text instead.
  const light = colors.scheme === 'light';
  const tileBg = solid ? colors.contrast : light ? mix(accent, '#ffffff', 0.82) : mix(accent, '#000000', 0.7);
  const textColor = solid ? colors.onContrast : light ? mix(accent, '#000000', 0.45) : mix(accent, '#ffffff', 0.3);
  const fg = on ? textColor : colors.textFaint;
  const sub = on ? (solid ? colors.onContrastMuted : withAlpha(textColor, 0.75)) : colors.textFaint;

  const trackBg = on ? accent : light ? '#d1d1d6' : '#3a3a3c';
  const knobBg = on ? tileBg : colors.textFaint;
  const minusBg = on ? (solid ? withAlpha(colors.onContrast, 0.12) : withAlpha(accent, 0.2)) : colors.surfaceRaised;
  const minusFg = on ? (solid ? colors.onContrast : accent) : colors.onContrastMuted;
  const plusBg = on ? (solid ? colors.onContrast : accent) : colors.surfaceRaised;
  const plusFg = on ? (solid ? colors.contrast : s.chipFg) : colors.onContrastMuted;
  // A switched-off tile is plain Liquid Glass where available; switched-on
  // tiles stay solid.
  const offGlass = !on && glassAvailable();

  // Switching the goal on or off gives the tile a small springy pop.
  const pop = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReduceMotion();
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (reduceMotion) return;
    pop.setValue(0.94);
    Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
  }, [on, pop, reduceMotion]);

  return (
    <Animated.View
      style={[
        { transform: [{ scale: pop }] },
        styles.tile,
        fullWidth ? styles.full : styles.half,
        on
          ? { backgroundColor: tileBg, borderColor: accent }
          : offGlass
            ? styles.tileGlass
            : { backgroundColor: colors.surface, borderColor: colors.surface },
        !on && styles.tileOff,
      ]}
    >
      {offGlass && <GlassFill fallback={colors.surface} borderRadius={radius.lg} />}
      <View style={styles.tileTop}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.tileLabel, { color: fg }]}>
            {label}
            {on && <Text style={[styles.tileUnit, { color: sub }]}> ({unit})</Text>}
          </Text>
          {on && <Text style={[styles.tileKind, { color: sub }]}>{kind}</Text>}
        </View>
        {onToggle && (
          <Pressable
            onPress={onToggle}
            haptic="select"
            accessibilityRole="switch"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`Track ${label.toLowerCase()}`}
            hitSlop={8}
            style={[styles.toggle, { backgroundColor: trackBg, justifyContent: on ? 'flex-end' : 'flex-start' }]}
          >
            <View style={[styles.knob, { backgroundColor: knobBg }]} />
          </Pressable>
        )}
      </View>

      {/* A switched-off goal shows only its name and switch. */}
      {on && (
        <View style={styles.stepperRow}>
          <StepButton
            symbol="−"
            onPress={onDec}
            accessibilityLabel={`Decrease ${label.toLowerCase()}`}
            bg={minusBg}
            fg={minusFg}
          />
          <RollingValue value={value} color={fg} />
          <StepButton
            symbol="+"
            onPress={onInc}
            accessibilityLabel={`Increase ${label.toLowerCase()}`}
            bg={plusBg}
            fg={plusFg}
          />
        </View>
      )}
      {on && footer}
    </Animated.View>
  );
}

// "392 kcal · 25P 40C 14F per serving", each macro letter in its colour.
function RecipeServingLine({ recipe }: { recipe: Recipe }) {
  const styles = useStyles();
  const { calories, macros } = recipeServing(recipe);
  return (
    <Text style={styles.recipeSub} numberOfLines={1}>
      {fmtNum(calories)} kcal ·
      {macros.map((m) => (
        <Text key={m.key}>
          {' '}
          {m.amount}
          <Text style={[styles.recipeLetter, { color: MACRO_COLOR[m.key] }]}>{m.letter}</Text>
        </Text>
      ))}
      {' '}per serving
    </Text>
  );
}
const MACRO_COLOR = Object.fromEntries(MACROS.map((m) => [m.key, m.color])) as Record<string, string>;

// A − or + stepper button that squeezes in while pressed and springs back.
function StepButton({
  symbol,
  onPress,
  accessibilityLabel,
  bg,
  fg,
}: {
  symbol: string;
  onPress: () => void;
  accessibilityLabel: string;
  bg: string;
  fg: string;
}) {
  const styles = useStyles();
  const scale = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReduceMotion();
  const to = (v: number, bounce: boolean) => {
    if (reduceMotion) return;
    Animated.spring(scale, { toValue: v, friction: bounce ? 3.5 : 8, tension: bounce ? 220 : 300, useNativeDriver: true }).start();
  };
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => to(0.82, false)}
      onPressOut={() => to(1, true)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={4}
    >
      <Animated.View style={[styles.stepButton, { backgroundColor: bg, transform: [{ scale }] }]}>
        <Text style={[styles.stepText, { color: fg }]}>{symbol}</Text>
      </Animated.View>
    </Pressable>
  );
}

// The goal's number. A change rolls it: the old number slides out (up when
// going up, down when going down) as the new one slides in from the other side.
const ROLL = 18;
function RollingValue({ value, color }: { value: number; color: string }) {
  const styles = useStyles();
  const reduceMotion = useReduceMotion();
  const roll = useRef(new Animated.Value(1)).current; // 0 old shown, 1 new shown
  const [previous, setPrevious] = useState<{ value: number; dir: 1 | -1 } | null>(null);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    const dir = value > last.current ? 1 : -1;
    const old = last.current;
    last.current = value;
    if (reduceMotion) return;
    setPrevious({ value: old, dir });
    roll.stopAnimation();
    roll.setValue(0);
    Animated.spring(roll, { toValue: 1, friction: 7, tension: 140, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setPrevious(null);
    });
  }, [value, roll, reduceMotion]);

  const dir = previous?.dir ?? 1;
  // styles.value nudges the digits down 2pt; keep that in the animation.
  const move = (from: number, to: number) => roll.interpolate({ inputRange: [0, 1], outputRange: [from + 2, to + 2] });
  return (
    <View style={styles.valueWrap}>
      {previous && (
        <Animated.Text
          style={[styles.value, styles.valueOld, { color, opacity: roll.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }), transform: [{ translateY: move(0, -dir * ROLL) }] }]}
          numberOfLines={1}
        >
          {previous.value}
        </Animated.Text>
      )}
      <Animated.Text
        style={[styles.value, { color, opacity: previous ? roll : 1, transform: [{ translateY: previous ? move(dir * ROLL, 0) : 2 }] }]}
        numberOfLines={1}
      >
        {value}
      </Animated.Text>
    </View>
  );
}

// Blend '#rrggbb' toward another colour; amount 0 = a, 1 = b.
function mix(a: string, b: string, amount: number): string {
  const ca = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const cb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return '#' + ca.map((v, i) => Math.round(v + (cb[i] - v) * amount).toString(16).padStart(2, '0')).join('');
}

// '#rrggbb' + opacity -> '#rrggbbaa'.
function withAlpha(hex: string, alpha: number): string {
  return hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
}

const useStyles = makeStyles((colors) => ({
  sectionTitle: { fontFamily: fonts.bold, fontSize: 20, color: colors.text, paddingTop: 26, paddingBottom: 10, paddingHorizontal: 4 },
  recipeEmpty: { fontFamily: fonts.medium, fontSize: 15, color: colors.textMuted, paddingHorizontal: 4 },
  recipeRow: { backgroundColor: colors.surface, borderRadius: radius.card, paddingVertical: 14, paddingHorizontal: 16, gap: 3, marginBottom: 8 },
  recipeTitle: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
  recipeSub: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  recipeLetter: { fontFamily: fonts.bold },
  importButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    alignSelf: 'center',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.scheme === 'light' ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.07)',
  },
  importText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.onContrast },
  offerBackdrop: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'center', padding: 24 },
  offerCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 20, gap: 12 },
  offerTitle: { fontFamily: fonts.bold, fontSize: 18, color: colors.text },
  offerMath: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.textMuted },
  offerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  offerOptionText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
  offerOptionKcal: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  customInput: {
    flex: 1,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.lg,
    paddingVertical: 12,
    paddingHorizontal: 14,
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.text,
  },
  customSave: { backgroundColor: colors.contrast, borderRadius: radius.pill, paddingVertical: 12, paddingHorizontal: 20 },
  offerUse: { backgroundColor: colors.contrast, borderRadius: radius.pill, paddingVertical: 13, alignItems: 'center', marginTop: 4 },
  offerUseText: { fontFamily: fonts.bold, fontSize: 15, color: colors.onContrast },
  offerCancel: { paddingVertical: 8, alignItems: 'center' },
  offerCancelText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.textMuted },
  container: { flex: 1, backgroundColor: colors.bg },
  // Room to scroll the last cards clear of the bottom fade.
  scrollContent: { paddingHorizontal: 12, paddingBottom: 40 },
  errorText: { fontFamily: fonts.regular, color: colors.danger, fontSize: 14, marginBottom: 10, paddingHorizontal: 8 },
  // Same 10pt gap between columns and rows.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    borderRadius: radius.lg,
    padding: 14, // + 2pt border = 16pt inset, as before
    borderWidth: 2,
    minHeight: 178,
    justifyContent: 'space-between',
    gap: 10,
    overflow: 'hidden',
  },
  // Glass has no outline, so the 2pt border becomes padding.
  tileGlass: { borderWidth: 0, padding: 16 },
  // Switched off: just the name and switch, so no fixed height, and it
  // doesn't stretch to match a switched-on neighbour in its row.
  tileOff: { minHeight: 0, justifyContent: 'center', alignSelf: 'flex-start' },
  // Two per row: each grows to fill half the row minus the 10pt gap.
  half: { flexGrow: 1, flexBasis: '40%' },
  full: { width: '100%' },
  tileTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  tileLabel: { fontFamily: fonts.bold, fontSize: 19, letterSpacing: -0.4 },
  tileKind: { fontFamily: fonts.medium, fontSize: 12.5, marginTop: 2 },
  toggle: { width: 46, height: 28, borderRadius: radius.pill, padding: 3, flexDirection: 'row' },
  knob: { width: 22, height: 22, borderRadius: radius.pill },
  stepperRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 2 },
  stepButton: { width: 40, height: 40, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  stepText: { fontFamily: fonts.semiBold, fontSize: 22, lineHeight: 26 },
  valueWrap: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', minWidth: 0, overflow: 'hidden' },
  valueOld: { position: 'absolute' },
  // One fixed size for every tile. Sodium (4-digit goals) gets a
  // full-width tile so its number fits at this size. lineHeight ==
  // fontSize plus a small nudge (digits have no descenders) centres the
  // digits on the −/+ buttons.
  value: { fontFamily: fonts.extraBold, ...numberText(30), lineHeight: 30, transform: [{ translateY: 2 }] },
  tileUnit: { fontFamily: fonts.semiBold, fontSize: 15, letterSpacing: 0 },
  accountEmail: { fontFamily: fonts.regular, fontSize: 13, color: colors.textFaint, paddingTop: 22, paddingBottom: 6, textAlign: 'center' },
}));
