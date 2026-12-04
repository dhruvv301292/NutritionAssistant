import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Dimensions, PanResponder, ScrollView, StyleSheet, Text, View } from 'react-native';
import Pressable from '../components/HapticPressable';
import { haptics } from '../haptics';
import PagerView from 'react-native-pager-view';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { dailySummary, getFirstLogDay, getGoals } from '../api/client';
import Dashboard from '../components/Dashboard';
import LogMealSheet from '../components/LogMealSheet';
import MacroBreakdownSheet from '../components/MacroBreakdownSheet';
import BottomFade from '../components/BottomFade';
import FadingHeader from '../components/FadingHeader';
import ScreenHeader from '../components/ScreenHeader';
import WeekSummaryCard from '../components/WeekSummaryCard';
import { dayBurnedText, energyBalance, weekDaysToCount, weekSummary, type DayIntake, type EnergyBalance, type WeekResult } from '../weekSummary';
import { healthAvailable, readDailyBurned } from '../fitnessData';
import type { CaloriesDef, MacroDef } from '../macros';
import { colors, fonts, numberText, radius } from '../theme';
import { dateKey, daySwipe, historyLastDay, historyRange, pageOfWeek, shiftSelection, startOfWeek, weekAtPage, weekDates, weekRangeLabel } from '../dateUtils';
import type { DailySummary, Goals, Slot } from '../types/api';
import { useTabBarSpace } from '../tabBarSpace';

const LONG_PRESS_MS = 400;

const WEEKDAY_LABELS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

// Horizontal distance (pt) a swipe must travel to change the day.
const SWIPE_DISTANCE = 60;

export default function HistoryScreen({
  focused,
  onSwipeToToday,
}: {
  focused: boolean;
  // Called when the user swipes left while today is shown (the tab pager
  // is locked on History, so this screen hands the gesture over).
  onSwipeToToday?: () => void;
}) {
  const [headerHeight, setHeaderHeight] = useState(0);
  const tabBarSpace = useTabBarSpace();
  // A meal card is being dragged between slots: no scrolling or day swipes.
  const [dragging, setDragging] = useState(false);
  const draggingRef = useRef(false);
  draggingRef.current = dragging;
  // History is past days only; it opens on yesterday.
  const [selectedDate, setSelectedDate] = useState(() => historyLastDay(new Date()));
  const [weekStart, setWeekStart] = useState(() => {
    const [y, m, d] = historyLastDay(new Date()).split('-').map(Number);
    return startOfWeek(new Date(y, m - 1, d));
  });
  // The week shown, readable without waiting for a re-render, and the
  // current week (the strip's last page) as of when History mounted.
  const weekStartRef = useRef(weekStart);
  weekStartRef.current = weekStart;
  const currentWeekStartRef = useRef(startOfWeek(new Date()));
  // How far back History goes (4 weeks before the first log). Until it's
  // known, only this week and the 4 before are shown.
  const [range, setRange] = useState(() => historyRange(null, startOfWeek(new Date())));
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const loadRange = useCallback(() => {
    getFirstLogDay()
      .then((r) => setRange(historyRange(r.first_day, currentWeekStartRef.current)))
      .catch(() => {});
  }, []);
  // The last loaded day, tagged with its date so a render never shows one
  // day's tiles under another day's selection.
  const [loaded, setLoaded] = useState<{ date: string; data: DailySummary } | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeMacro, setActiveMacro] = useState<MacroDef | CaloriesDef | null>(null);
  const weekPagerRef = useRef<PagerView>(null);
  // Day cards start collapsed to the summary; once opened, meals stay
  // open while swiping between days.
  const [mealsOpen, setMealsOpen] = useState(false);
  // Past day the Log a meal sheet is adding to (null = closed).
  const [addFor, setAddFor] = useState<{ date: string; slot?: Slot } | null>(null);
  const chevronTurn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(chevronTurn, { toValue: mealsOpen ? 1 : 0, duration: 260, useNativeDriver: true }).start();
  }, [mealsOpen, chevronTurn]);

  // Days already loaded, so swiping between days shows data straight away
  // instead of flashing a spinner mid-slide. Each visit still refreshes it.
  const cacheRef = useRef(new Map<string, DailySummary>());
  const selectedRef = useRef(selectedDate);
  selectedRef.current = selectedDate;

  // Calories burned per day from Health (active + resting); a Health
  // failure just leaves the line out.
  const [burnedByDate, setBurnedByDate] = useState<Record<string, number>>({});

  const load = useCallback((date: string) => {
    setError(null);
    if (healthAvailable()) {
      readDailyBurned([date])
        .then((r) => setBurnedByDate((b) => ({ ...b, [date]: r[date] ?? 0 })))
        .catch(() => {});
    }
    const cached = cacheRef.current.get(date);
    if (cached) setLoaded({ date, data: cached });
    Promise.all([dailySummary(date), getGoals()])
      .then(([s, g]) => {
        cacheRef.current.set(date, s);
        if (selectedRef.current !== date) return;
        setLoaded({ date, data: s });
        setGoals(g);
      })
      .catch(() => {
        if (selectedRef.current === date && !cached) setError('Could not load that day.');
      });
    // Preload the neighbouring days a swipe would land on.
    const [y, m, d] = date.split('-').map(Number);
    for (const offset of [-1, 1]) {
      const key = dateKey(new Date(y, m - 1, d + offset));
      if (key > historyLastDay(new Date()) || cacheRef.current.has(key)) continue;
      dailySummary(key)
        .then((s) => cacheRef.current.set(key, s))
        .catch(() => {});
    }
  }, []);

  useEffect(() => { if (focused) load(selectedDate); }, [focused, load, selectedDate]);
  useEffect(() => { if (focused) loadRange(); }, [focused, loadRange]);

  const summary =
    loaded?.date === selectedDate ? loaded.data : cacheRef.current.get(selectedDate) ?? null;

  const lastDay = historyLastDay(new Date());
  const todayKey = dateKey(new Date());

  // Keep the week strip on the selected day's week when a day swipe crosses
  // into another week.
  useEffect(() => {
    const [sy, sm, sd] = selectedDate.split('-').map(Number);
    const week = startOfWeek(new Date(sy, sm - 1, sd));
    if (dateKey(week) === dateKey(weekStartRef.current)) return;
    weekStartRef.current = week;
    setWeekStart(week);
    // Slide the strip there (its page-selected event then finds the week
    // already set and does nothing).
    weekPagerRef.current?.setPage(pageOfWeek(week, currentWeekStartRef.current, rangeRef.current.pages));
  }, [selectedDate]);

  // Day swipes on the content: it follows the finger, then slides out and
  // the new day slides in.
  const dragX = useRef(new Animated.Value(0)).current;
  const slideInFrom = useRef<number | null>(null);
  useEffect(() => {
    const from = slideInFrom.current;
    if (from === null) return;
    slideInFrom.current = null;
    // One frame after the new day is on screen (still off to the side),
    // slide it in.
    let started = false;
    const frame = requestAnimationFrame(() => {
      started = true;
      dragX.setValue(from);
      Animated.spring(dragX, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
    });
    return () => {
      cancelAnimationFrame(frame);
      // Never leave the content parked off-screen.
      if (!started) dragX.setValue(0);
    };
  }, [selectedDate, dragX]);
  const swipeRef = useRef({ selectedDate, onSwipeToToday });
  swipeRef.current = { selectedDate, onSwipeToToday };
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => !draggingRef.current && Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_, g) => {
        // On today a left swipe hands over to the Today tab, whose own pager
        // animation moves the whole screen; don't drag the tiles first.
        const onLastDay = swipeRef.current.selectedDate >= historyLastDay(new Date());
        dragX.setValue(onLastDay && g.dx < 0 ? 0 : g.dx * 0.6);
      },
      onPanResponderTerminate: () => Animated.spring(dragX, { toValue: 0, useNativeDriver: true }).start(),
      onPanResponderRelease: (_, g) => {
        const settle = () => Animated.spring(dragX, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        if (Math.abs(g.dx) < SWIPE_DISTANCE) return settle();
        const { selectedDate: current, onSwipeToToday: toToday } = swipeRef.current;
        const result = daySwipe(current, g.dx > 0 ? 'right' : 'left', historyLastDay(new Date()));
        if ('todayTab' in result) {
          dragX.setValue(0);
          toToday?.();
          return;
        }
        // History stops 4 weeks before the first log.
        if (result.date < rangeRef.current.earliestDay) return settle();
        const width = Dimensions.get('window').width;
        const out = g.dx > 0 ? width : -width;
        Animated.timing(dragX, { toValue: out, duration: 140, useNativeDriver: true }).start(() => {
          // Stay off-screen until the new day has rendered (see the effect
          // below); sliding in now would bring the old day's tiles back.
          slideInFrom.current = -out * 0.35;
          haptics.tick();
          setSelectedDate(result.date);
        });
      },
    })
  ).current;
  const currentWeekStart = currentWeekStartRef.current;
  const isCurrentWeek = dateKey(weekStart) === dateKey(currentWeekStart);

  // One page per week (two years back to this week), so swiping weeks is a
  // plain native scroll with no re-centring jump.
  function handlePageSelected(page: number) {
    const next = weekAtPage(page, currentWeekStart, range.pages);
    const prev = weekStartRef.current;
    if (dateKey(next) === dateKey(prev)) return;
    const delta = Math.round((next.getTime() - prev.getTime()) / (24 * 3600 * 1000));
    weekStartRef.current = next;
    haptics.tick();
    setWeekStart(next);
    // Keep the selection at the same weekday in the new week.
    setSelectedDate((p) => shiftSelection(p, delta, historyLastDay(new Date())));
  }

  const [y, mo, da] = selectedDate.split('-').map(Number);
  const sel = new Date(y, mo - 1, da);
  const subtitle = sel.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

  const shownWeek = weekDates(weekStart);
  const shownPage = pageOfWeek(weekStart, currentWeekStart, range.pages);

  // Long-press on the week strip: summary of the week shown. Keyed by the
  // week's start so a result for a week swiped away is dropped.
  const [weekCard, setWeekCard] = useState<{ week: string; state: 'loading' | WeekResult; balance?: EnergyBalance | null } | null>(null);
  const shownWeekRef = useRef('');
  shownWeekRef.current = dateKey(weekStart);
  const closeWeekCard = useCallback(() => setWeekCard(null), []);
  // The day's content dims while the week summary is up.
  const contentDim = useRef(new Animated.Value(1)).current;
  const summaryUp = !!weekCard;
  useEffect(() => {
    Animated.timing(contentDim, { toValue: summaryUp ? 0.3 : 1, duration: 150, useNativeDriver: true }).start();
  }, [summaryUp, contentDim]);

  function openWeekSummary() {
    haptics.thump();
    if (!goals) return;
    const week = dateKey(weekStart);
    const dates = weekDaysToCount(shownWeek.map(dateKey), dateKey(new Date()));
    const current = isCurrentWeek;
    const dailyGoal = goals.calorie_goal;
    setWeekCard({ week, state: 'loading' });
    // Calories burned come from Health alongside; any Health failure just
    // hides the burned/balance lines.
    const burned = healthAvailable() ? readDailyBurned(dates).catch(() => ({})) : Promise.resolve({});
    Promise.all([
      Promise.all(
        dates.map(async (d): Promise<DayIntake> => {
          const s = cacheRef.current.get(d) ?? (await dailySummary(d));
          cacheRef.current.set(d, s);
          return { date: d, calories: s.total.calories, mealCount: s.meals.length };
        })
      ),
      burned,
    ])
      .then(([days, burnedByDate]) => {
        if (shownWeekRef.current !== week) return;
        const state = weekSummary(days, dailyGoal, current);
        const balance = state.kind === 'summary' ? energyBalance(days, burnedByDate) : null;
        setWeekCard((c) => (c && c.week === week ? { week, state, balance } : c));
      })
      .catch(() => {
        setWeekCard((c) =>
          c && c.week === week ? { week, state: { kind: 'message', text: 'Could not load this week.' } } : c
        );
      });
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={{ flex: 1 }}>
        <Animated.View style={{ flex: 1, opacity: contentDim, transform: [{ translateX: dragX }] }} {...pan.panHandlers}>
          <ScrollView style={{ flex: 1 }} scrollEnabled={!dragging} contentContainerStyle={[styles.scrollContent, { paddingTop: headerHeight, paddingBottom: 40 + tabBarSpace }]}>
            {error && <Text style={styles.errorText}>{error}</Text>}
            {!error && (!summary || !goals) && <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} />}
            {summary && goals && dayBurnedText(burnedByDate[selectedDate]) && (
              <Text style={styles.burned}>{dayBurnedText(burnedByDate[selectedDate])}</Text>
            )}
            {summary && goals && summary.meals.length === 0 && (
              <Pressable
                onPress={() => setAddFor({ date: selectedDate })}
                accessibilityRole="button"
                accessibilityLabel="Nothing logged. Add a meal to this day"
                style={styles.emptyDay}
              >
                <Text style={styles.emptyTitle}>Nothing logged</Text>
                <Text style={styles.emptySub}>Tap to add a meal to this day.</Text>
              </Pressable>
            )}
            {summary && goals && summary.meals.length > 0 && (
              // One darker card holds the day's summary and meals together.
              <View style={styles.dayCard}>
                <Dashboard
                  summary={summary}
                  goals={goals}
                  onOpenMacro={setActiveMacro}
                  onChanged={() => load(selectedDate)}
                  compact
                  showMeals={mealsOpen}
                  onAddToSlot={(slot) => setAddFor({ date: selectedDate, slot })}
                  onDragChange={setDragging}
                  mealsToggle={
                    <View style={styles.mealsRow}>
                      <Pressable
                        onPress={() => setMealsOpen((o) => !o)}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: mealsOpen }}
                        accessibilityLabel={mealsOpen ? 'Hide meals' : 'Show meals'}
                        hitSlop={6}
                        style={styles.mealsToggle}
                      >
                        <Text style={styles.mealsToggleText}>
                          {summary.meals.length} {summary.meals.length === 1 ? 'meal' : 'meals'}
                        </Text>
                        <Animated.View
                          style={{
                            transform: [
                              { rotate: chevronTurn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] }) },
                            ],
                          }}
                        >
                          <Feather name="chevron-down" size={18} color={colors.textMuted} />
                        </Animated.View>
                      </Pressable>
                      <Pressable
                        onPress={() => setAddFor({ date: selectedDate })}
                        accessibilityRole="button"
                        accessibilityLabel="Add a meal to this day"
                        hitSlop={6}
                        style={styles.addMeal}
                      >
                        <Feather name="plus" size={15} color={colors.text} />
                        <Text style={styles.addMealText}>Add meal</Text>
                      </Pressable>
                    </View>
                  }
                />
              </View>
            )}
          </ScrollView>
        </Animated.View>

        <BottomFade height={30} even />
        <FadingHeader onHeight={setHeaderHeight} extra={10}>
            {/* While the week summary is up, the subtitle shows the week. */}
            <ScreenHeader title="History" subtitle={weekCard ? weekRangeLabel(weekStart) : subtitle} />

          <View style={styles.stripWrap}>
          <Pressable
            style={[styles.weekStrip, weekCard && styles.weekStripOpen]}
            onLongPress={openWeekSummary}
            onPressOut={closeWeekCard}
            delayLongPress={LONG_PRESS_MS}
            // Not one accessibility element: VoiceOver must still reach
            // each date chip.
            accessible={false}
          >
            <PagerView
              // Re-created when the range changes so pages and position line up.
              key={range.pages}
              ref={weekPagerRef}
              style={styles.weekPager}
              initialPage={shownPage}
              onPageSelected={(e) => handlePageSelected(e.nativeEvent.position)}
              // Holding for the week summary locks the strip in place.
              scrollEnabled={!weekCard}
            >
              {Array.from({ length: range.pages }, (_, page) => {
                // Only weeks near the one shown get their dates; the rest are
                // empty placeholders, so the strip stays light.
                if (Math.abs(page - shownPage) > 4) return <View key={page} />;
                const week = weekDates(weekAtPage(page, currentWeekStart, range.pages));
                return (
                <View key={page} style={styles.dateRow}>
                  {week.map((day, wi) => {
                    const key = dateKey(day);
                    const isSelected = key === selectedDate;
                    // Today and later aren't selectable: today lives on the Today tab.
                    // Today is shown (marked with a red tab) and opens the Today tab.
                    const isToday = key === todayKey;
                    const isFuture = key > lastDay && !isToday;
                    // While long-pressed the strip turns white with plain dark
                    // dates: no selected circle (today's red tab stays, to show
                    // how far into the week we are).
                    const lit = !!weekCard;
                    const color = lit ? colors.ink : isSelected ? colors.ink : colors.text;
                    return (
                      <Pressable
                        key={key}
                        disabled={isFuture}
                        onPress={() => (isToday ? onSwipeToToday?.() : setSelectedDate(key))}
                        haptic="select"
                        onLongPress={openWeekSummary}
                        onPressOut={closeWeekCard}
                        delayLongPress={LONG_PRESS_MS}
                        accessibilityLabel={
                          isToday
                            ? 'Today, open the Today tab'
                            : day.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
                        }
                        accessibilityState={{ selected: isSelected, disabled: isFuture }}
                        style={[styles.dateChip, isSelected && !lit && styles.dateChipSelected, isFuture && { opacity: 0.35 }]}
                      >
                        {isToday && <View style={styles.todayTab} />}
                        <Text style={[styles.weekday, { color }]}>{WEEKDAY_LABELS[wi]}</Text>
                        <Text style={[styles.dateNum, { color }]}>{day.getDate()}</Text>
                      </Pressable>
                    );
                  })}
                </View>
                );
              })}
            </PagerView>
          </Pressable>
          {/* Shown only while held: released, it goes away. */}
          {weekCard && (
            <WeekSummaryCard
              state={weekCard.state}
              balance={weekCard.balance ?? null}
              weekLabel={weekStart.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              dailyGoal={goals?.calorie_goal ?? 0}
            />
          )}
          </View>
        </FadingHeader>

        <LogMealSheet
          visible={addFor !== null}
          mode="idle"
          forDate={addFor?.date}
          forSlot={addFor?.slot}
          trackedMacros={goals?.tracked_macros ?? []}
          onClose={() => setAddFor(null)}
          onMealSaved={() => {
            // Refresh the day the meal went to (drop its cached copy first).
            if (addFor) cacheRef.current.delete(addFor.date);
            load(selectedDate);
            // A meal added to an earlier day can move the first log back.
            loadRange();
          }}
        />

        {summary && activeMacro && (
          <MacroBreakdownSheet
            visible={!!activeMacro}
            onClose={() => setActiveMacro(null)}
            macro={activeMacro}
            total={summary.total[activeMacro.key]}
            meals={summary.meals}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  weekStrip: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 10, overflow: 'hidden' },
  stripWrap: { marginHorizontal: 12, marginBottom: 10, zIndex: 1 },
  weekStripOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, backgroundColor: colors.white },
  weekPager: { height: 58 },
  dateRow: { flexDirection: 'row', paddingHorizontal: 10, gap: 4 },
  dateChip: { flex: 1, alignItems: 'center', gap: 4, paddingTop: 8, paddingBottom: 9, borderRadius: radius.pill },
  todayTab: { position: 'absolute', top: 0, width: 18, height: 4, borderRadius: 2, backgroundColor: colors.danger },
  dateChipSelected: { backgroundColor: colors.white },
  weekday: { fontFamily: fonts.semiBold, fontSize: 11, letterSpacing: 0.44, opacity: 0.7 },
  dateNum: { fontFamily: fonts.bold, ...numberText(19) },
  // Room to scroll the last cards clear of the bottom fade.
  scrollContent: { paddingHorizontal: 12, paddingBottom: 40 },
  dayCard: { backgroundColor: colors.surfaceSunken, borderRadius: radius.lg + 8, padding: 8, paddingBottom: 4 },
  mealsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, paddingBottom: 6, paddingHorizontal: 6 },
  mealsToggle: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  addMeal: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
  addMealText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  mealsToggleText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.textMuted },
  emptyDay: {
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 4,
  },
  burned: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.textMuted, marginBottom: 10, fontVariant: ['tabular-nums'] },
  emptyTitle: { fontFamily: fonts.bold, fontSize: 17, color: colors.text },
  emptySub: { fontFamily: fonts.regular, fontSize: 14, color: colors.textFaint },
  errorText: { fontFamily: fonts.regular, color: colors.danger, fontSize: 14, paddingHorizontal: 8 },
});
