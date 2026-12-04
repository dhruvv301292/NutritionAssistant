import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Pressable from '../components/HapticPressable';
import InputModeButtons, { type InputMode } from '../components/InputModeButtons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { dailySummary, getGoals } from '../api/client';
import ArcFade from '../components/ArcFade';
import Dashboard from '../components/Dashboard';
import LogMealSheet from '../components/LogMealSheet';
import MacroBreakdownSheet from '../components/MacroBreakdownSheet';
import FadingHeader from '../components/FadingHeader';
import ScreenHeader from '../components/ScreenHeader';
import { dangerKeys, newlyInDanger, type CaloriesDef, type MacroDef } from '../macros';
import { haptics } from '../haptics';
import { colors, fonts, radius } from '../theme';
import { dateKey, formatDateLabel } from '../dateUtils';
import type { DailySummary, Goals, Slot } from '../types/api';
import { useTabBarSpace } from '../tabBarSpace';
import { useReduceMotion } from '../useReduceMotion';

// The floating input buttons are big at rest and shrink to COMPACT_SIZE while
// scrolling down the page; scrolling back up (or reaching the top) grows them.
const BIG_SIZE = 68;
const COMPACT_SIZE = 52;
const COMPACT_SCALE = COMPACT_SIZE / BIG_SIZE;
// Ignore jitter smaller than this (points) when deciding the direction.
const SCROLL_SLOP = 4;
const TOP_ZONE = 24;

export default function TodayScreen({ focused }: { focused: boolean }) {
  const [headerHeight, setHeaderHeight] = useState(0);
  const tabBarSpace = useTabBarSpace();
  // A meal card is being dragged between slots: the page stops scrolling.
  const [dragging, setDragging] = useState(false);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<InputMode>('keyboard');
  // Slot to start on when opened from an empty slot (else the time of day).
  const [sheetSlot, setSheetSlot] = useState<Slot | undefined>(undefined);
  const [activeMacro, setActiveMacro] = useState<MacroDef | CaloriesDef | null>(null);

  // 1 = big, 0 = compact.
  const grow = useRef(new Animated.Value(1)).current;
  const bigRef = useRef(true);
  const lastY = useRef(0);
  const reduceMotion = useReduceMotion();

  function setBig(big: boolean) {
    if (bigRef.current === big) return;
    bigRef.current = big;
    if (reduceMotion) {
      grow.setValue(big ? 1 : 0);
      return;
    }
    Animated.spring(grow, { toValue: big ? 1 : 0, friction: 9, tension: 120, useNativeDriver: true }).start();
  }

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
    const y = contentOffset.y;
    // At the bottom the bounce scrolls back up on its own: not the user
    // scrolling up, so leave the buttons as they are.
    const bottomY = contentSize.height - layoutMeasurement.height;
    if (y > TOP_ZONE && y >= bottomY - TOP_ZONE) {
      lastY.current = y;
      return;
    }
    const dy = y - lastY.current;
    if (y <= TOP_ZONE) setBig(true);
    else if (dy > SCROLL_SLOP) setBig(false);
    else if (dy < -SCROLL_SLOP) setBig(true);
    if (Math.abs(dy) > SCROLL_SLOP || y <= TOP_ZONE) lastY.current = y;
  }

  // Danger glows seen on the last load, to buzz when a log adds a new one.
  const dangerRef = useRef<string[] | null>(null);

  const load = useCallback(() => {
    setError(null);
    const today = dateKey(new Date());
    Promise.all([dailySummary(today), getGoals()])
      .then(([s, g]) => {
        const danger = dangerKeys(s.total, g, new Date());
        if (newlyInDanger(dangerRef.current, danger)) haptics.warning();
        dangerRef.current = danger;
        setSummary(s);
        setGoals(g);
      })
      .catch(() => setError("Could not load today's data."));
  }, []);

  useEffect(() => { if (focused) load(); }, [focused, load]);

  function openSheet(mode: InputMode, slot?: Slot) {
    setSheetMode(mode);
    setSheetSlot(slot);
    setSheetOpen(true);
  }

  const now = new Date();

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1 }} scrollEnabled={!dragging} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={[styles.scrollContent, { paddingTop: headerHeight, paddingBottom: 100 + tabBarSpace }]}>
          {error && (
            <Pressable onPress={load} style={styles.errorCard}>
              <Text style={styles.errorText}>{error}</Text>
              <Text style={styles.retryText}>Tap to retry</Text>
            </Pressable>
          )}
          {!error && (!summary || !goals) && <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} />}
          {summary && goals && <Dashboard
              onDragChange={setDragging}
              summary={summary}
              goals={goals}
              onOpenMacro={setActiveMacro}
              onChanged={load}
              now={now}
              onAddToSlot={(slot) => openSheet('keyboard', slot)}
            />}
        </ScrollView>

        <FadingHeader onHeight={setHeaderHeight}>
          <ScreenHeader title="Today" subtitle={formatDateLabel(now)} />
        </FadingHeader>

        <ArcFade height={140} />
        <View style={[styles.floating, { bottom: 16 + tabBarSpace }]} pointerEvents="box-none">
          <Animated.View
            style={{
              transformOrigin: 'bottom',
              transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [COMPACT_SCALE, 1] }) }],
            }}
          >
            <InputModeButtons size={BIG_SIZE} gap={Math.round(18 / COMPACT_SCALE)} onPick={openSheet} />
          </Animated.View>
        </View>

        <LogMealSheet
          visible={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onMealSaved={load}
          trackedMacros={goals?.tracked_macros ?? []}
          mode={sheetMode}
          forSlot={sheetSlot}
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
  scrollContent: { paddingHorizontal: 12, paddingBottom: 100 },
  errorCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 4 },
  errorText: { fontFamily: fonts.semiBold, color: colors.text, fontSize: 15 },
  retryText: { fontFamily: fonts.regular, color: colors.textMuted, fontSize: 13 },
  floating: { position: 'absolute', left: 0, right: 0, bottom: 16 },
});
