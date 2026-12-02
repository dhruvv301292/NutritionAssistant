import { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, fonts, radius } from '../theme';
import { fmtNum } from '../macros';
import type { WeekResult } from '../weekSummary';

// The week strip's extension while it's long-pressed: the week's summary
// (or a short message), drawn as a continuation of the strip just below it.
// It overlays the content underneath rather than pushing it down.
export default function WeekSummaryCard({
  state,
  weekLabel,
  dailyGoal,
}: {
  state: 'loading' | WeekResult;
  weekLabel: string;
  dailyGoal: number;
}) {
  // Pops down from under the strip as the hold triggers, with extra room at
  // the top so the numbers sit below the finger pressing the strip.
  const drop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(drop, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true }).start();
  }, [drop]);

  return (
    // The white panel stays fixed against the strip; only its contents pop
    // down (clipped), so the spring's overshoot can't open a gap.
    <View style={styles.panel} pointerEvents="none">
      <Animated.View
        style={[
          styles.content,
          {
            opacity: drop.interpolate({ inputRange: [0, 0.4], outputRange: [0, 1], extrapolate: 'clamp' }),
            transform: [{ translateY: drop.interpolate({ inputRange: [0, 1], outputRange: [-FINGER_ROOM, 0] }) }],
          },
        ]}
      >
      {state === 'loading' && <ActivityIndicator color={colors.ink} />}
      {state !== 'loading' && state.kind === 'message' && <Text style={styles.message}>{state.text}</Text>}
      {state !== 'loading' && state.kind === 'summary' && (
        <>
          <Text style={styles.title}>
            Week of {weekLabel} · {state.counted} of {state.total} {state.total === 1 ? 'day' : 'days'}
          </Text>
          <View style={styles.line}>
            <Text style={styles.label}>Consumed</Text>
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
      </Animated.View>
    </View>
  );
}

// Extra space above the summary so a finger on the strip doesn't cover it.
const FINGER_ROOM = 32;

const styles = StyleSheet.create({
  // White like the lit strip above it; squared top so the two read as one bar.
  panel: {
    position: 'absolute',
    top: '100%',
    left: 0,
    right: 0,
    backgroundColor: colors.white,
    borderBottomLeftRadius: radius.lg,
    borderBottomRightRadius: radius.lg,
    paddingHorizontal: 18,
    paddingTop: 6 + FINGER_ROOM,
    paddingBottom: 16,
    overflow: 'hidden',
  },
  content: { gap: 10 },
  title: { fontFamily: fonts.bold, fontSize: 15, color: colors.ink, paddingTop: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.inkMuted },
  value: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.ink, fontVariant: ['tabular-nums'] },
  verdictLine: { justifyContent: 'flex-start', alignItems: 'center', gap: 8, marginTop: 2 },
  verdict: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.ink },
  message: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.ink, textAlign: 'center', paddingTop: 10 },
});
