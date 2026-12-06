import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import Pressable from '../components/HapticPressable';
import { useCollapseOnScroll, useFloatingAdd } from '../addMeal';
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
import { fonts, radius, useColors, makeStyles } from '../theme';
import { dateKey, formatDateLabel } from '../dateUtils';
import type { DailySummary, Goals, Slot } from '../types/api';
import { useTabBarSpace } from '../tabBarSpace';


export default function TodayScreen({ focused }: { focused: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const [headerHeight, setHeaderHeight] = useState(0);
  const tabBarSpace = useTabBarSpace();
  // A meal card is being dragged between slots: the page stops scrolling.
  const [dragging, setDragging] = useState(false);
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  // Slot to start on when opened from an empty slot (else the time of day).
  const [sheetSlot, setSheetSlot] = useState<Slot | undefined>(undefined);
  const [activeMacro, setActiveMacro] = useState<MacroDef | CaloriesDef | null>(null);

  // The floating + (in App) collapses while scrolling down.
  const onScroll = useCollapseOnScroll();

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

  // The sheet always opens typing; mic and camera sit above the keyboard.
  function openSheet(slot?: Slot) {
    setSheetSlot(slot);
    setSheetOpen(true);
  }

  useFloatingAdd(focused, () => openSheet());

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
              onAddToSlot={(slot) => openSheet(slot)}
            />}
        </ScrollView>

        <FadingHeader onHeight={setHeaderHeight}>
          <ScreenHeader title="Today" subtitle={formatDateLabel(now)} />
        </FadingHeader>

        <ArcFade height={140} />

        <LogMealSheet
          visible={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onMealSaved={load}
          trackedMacros={goals?.tracked_macros ?? []}
          mode="keyboard"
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

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { paddingHorizontal: 12, paddingBottom: 100 },
  errorCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 4 },
  errorText: { fontFamily: fonts.semiBold, color: colors.text, fontSize: 15 },
  retryText: { fontFamily: fonts.regular, color: colors.textMuted, fontSize: 13 },
}));
