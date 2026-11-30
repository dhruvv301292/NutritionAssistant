import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { dailySummary, getGoals } from '../api/client';
import Dashboard from '../components/Dashboard';
import LogMealSheet from '../components/LogMealSheet';
import MacroBreakdownSheet from '../components/MacroBreakdownSheet';
import ScreenHeader from '../components/ScreenHeader';
import type { CaloriesDef, MacroDef } from '../macros';
import { colors, fonts, radius } from '../theme';
import { dateKey, formatDateLabel } from '../dateUtils';
import { suggestedSlot } from '../slots';
import type { DailySummary, Goals, MealLog } from '../types/api';

const MAIN_SLOTS = ['breakfast', 'lunch', 'dinner'] as const;

// Nudges toward the current meal, or flags a skipped previous one.
function promptText(now: Date, meals: MealLog[]): string {
  const slot = suggestedSlot(now);
  if (slot === 'snack') return 'Ready to log a snack?';
  const idx = MAIN_SLOTS.indexOf(slot);
  if (idx === 0) return 'Ready to log breakfast?';
  const prev = MAIN_SLOTS[idx - 1];
  return meals.some((m) => m.slot === prev) ? `Ready to log ${slot}?` : `Did you forget ${prev}?`;
}

export default function TodayScreen({ focused }: { focused: boolean }) {
  const [summary, setSummary] = useState<DailySummary | null>(null);
  const [goals, setGoals] = useState<Goals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetListen, setSheetListen] = useState(false);
  const [activeMacro, setActiveMacro] = useState<MacroDef | CaloriesDef | null>(null);

  const load = useCallback(() => {
    setError(null);
    const today = dateKey(new Date());
    Promise.all([dailySummary(today), getGoals()])
      .then(([s, g]) => {
        setSummary(s);
        setGoals(g);
      })
      .catch(() => setError("Could not load today's data."));
  }, []);

  useEffect(() => { if (focused) load(); }, [focused, load]);

  function openSheet(listen: boolean) {
    setSheetListen(listen);
    setSheetOpen(true);
  }

  const now = new Date();

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Today" subtitle={formatDateLabel(now)} />

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent}>
        {error && (
          <Pressable onPress={load} style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <Text style={styles.retryText}>Tap to retry</Text>
          </Pressable>
        )}
        {!error && (!summary || !goals) && <ActivityIndicator color={colors.text} style={{ marginTop: 40 }} />}
        {summary && goals && <Dashboard summary={summary} goals={goals} onOpenMacro={setActiveMacro} />}
      </ScrollView>

      <View style={styles.promptWrap}>
        <View style={styles.promptBar}>
          <Pressable
            onPress={() => openSheet(true)}
            style={styles.micButton}
            accessibilityRole="button"
            accessibilityLabel="Speak your meal"
          >
            <Feather name="mic" size={19} color={colors.ink} />
          </Pressable>
          <Pressable onPress={() => openSheet(false)} style={styles.promptTextButton} accessibilityRole="button">
            <Text style={styles.promptText}>{promptText(now, summary?.meals ?? [])}</Text>
          </Pressable>
        </View>
      </View>

      <LogMealSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onMealSaved={load}
        trackedMacros={goals?.tracked_macros ?? []}
        autoListen={sheetListen}
      />

      {summary && activeMacro && (
        <MacroBreakdownSheet
          visible={!!activeMacro}
          onClose={() => setActiveMacro(null)}
          label={activeMacro.label}
          macroKey={activeMacro.key}
          unit={activeMacro.unit}
          total={summary.total[activeMacro.key]}
          color={activeMacro.color}
          meals={summary.meals}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { paddingHorizontal: 12, paddingBottom: 12 },
  errorCard: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 4 },
  errorText: { fontFamily: fonts.semiBold, color: colors.text, fontSize: 15 },
  retryText: { fontFamily: fonts.regular, color: colors.textMuted, fontSize: 13 },
  promptWrap: { paddingHorizontal: 12, paddingBottom: 10 },
  promptBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    padding: 6,
  },
  micButton: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptTextButton: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', paddingRight: 12 },
  promptText: { fontFamily: fonts.medium, fontSize: 16, color: colors.textMuted },
});
