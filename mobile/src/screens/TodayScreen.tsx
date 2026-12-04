import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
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
        <ScrollView style={{ flex: 1 }} scrollEnabled={!dragging} contentContainerStyle={[styles.scrollContent, { paddingTop: headerHeight, paddingBottom: 100 + tabBarSpace }]}>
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
          <InputModeButtons size={60} onPick={openSheet} />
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
