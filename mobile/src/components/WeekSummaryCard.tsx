import { useEffect } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, fonts, radius } from '../theme';
import { fmtNum } from '../macros';
import type { WeekResult } from '../weekSummary';

const MESSAGE_MS = 4000;

// Floating card under History's week strip with the week's summary (or a
// short message). Tap anywhere to dismiss; messages also go away by
// themselves.
export default function WeekSummaryCard({
  state,
  weekLabel,
  dailyGoal,
  top,
  onClose,
}: {
  state: 'loading' | WeekResult | null;
  weekLabel: string;
  dailyGoal: number;
  top: number;
  onClose: () => void;
}) {
  const isMessage = state !== null && state !== 'loading' && state.kind === 'message';
  useEffect(() => {
    if (!isMessage) return;
    const t = setTimeout(onClose, MESSAGE_MS);
    return () => clearTimeout(t);
  }, [isMessage, onClose]);

  return (
    <Modal visible={state !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close week summary">
        <View style={[styles.card, { marginTop: top }]}>
          {state === 'loading' && <ActivityIndicator color={colors.text} />}
          {state !== null && state !== 'loading' && state.kind === 'message' && (
            <Text style={styles.message}>{state.text}</Text>
          )}
          {state !== null && state !== 'loading' && state.kind === 'summary' && (
            <>
              <Text style={styles.title}>
                Week of {weekLabel} · {state.counted} of {state.total} {state.total === 1 ? 'day' : 'days'}
              </Text>
              <View style={styles.line}>
                <Text style={styles.label}>Eaten</Text>
                <Text style={styles.value}>{fmtNum(state.eaten)} kcal</Text>
              </View>
              <View style={styles.line}>
                <Text style={styles.label}>Goal</Text>
                <Text style={styles.value}>
                  {fmtNum(state.goal)} kcal{' '}
                  <Text style={styles.label}>
                    ({state.counted} × {fmtNum(dailyGoal)})
                  </Text>
                </Text>
              </View>
              <View style={[styles.line, styles.verdictLine]}>
                <Feather
                  name={state.status === 'on-track' ? 'check-circle' : state.status === 'over' ? 'arrow-up-circle' : 'arrow-down-circle'}
                  size={17}
                  color={state.status === 'on-track' ? colors.accent2 : state.status === 'over' ? colors.danger : colors.accent}
                />
                <Text style={styles.verdict}>
                  {state.status === 'on-track'
                    ? `On track — ${state.percent}% ${state.eaten > state.goal ? 'over' : 'under'} goal`
                    : `${state.status === 'over' ? 'Over' : 'Under'} by ${state.percent}%`}
                </Text>
              </View>
            </>
          )}
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', paddingHorizontal: 12 },
  card: { backgroundColor: colors.surfaceRaised, borderRadius: radius.lg, padding: 16, gap: 10 },
  title: { fontFamily: fonts.bold, fontSize: 15, color: colors.text },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.textMuted },
  value: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  verdictLine: { justifyContent: 'flex-start', alignItems: 'center', gap: 8, marginTop: 2 },
  verdict: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text },
  message: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text, textAlign: 'center' },
});
