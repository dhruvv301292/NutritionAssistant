import { useId } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, fonts, radius } from '../theme';
import { CALORIES_MACRO, fmtNum, macroGoal, overLimitWarning, type CaloriesDef, type MacroDef } from '../macros';
import { darken, ringLaps } from '../ringMath';
import type { Goals, Nutrition } from '../types/api';

const BAR_HEIGHT = 8;

// History's compact day summary: one row per goal (calories, then each
// tracked macro) with its value against the goal and a progress bar. Past
// the goal the bar stays full and a second, darkening layer grows from the
// left (like the rings' second lap). Tapping a row opens the breakdown.
export default function SummaryBars({
  total,
  goals,
  tracked,
  onOpen,
}: {
  total: Nutrition;
  goals: Goals;
  tracked: MacroDef[];
  onOpen: (m: MacroDef | CaloriesDef) => void;
}) {
  const items: (MacroDef | CaloriesDef)[] = [CALORIES_MACRO, ...tracked];
  return (
    <View style={styles.card}>
      {items.map((m) => {
        const isCalories = m.key === 'calories';
        const value = total[m.key];
        const goal = isCalories ? goals.calorie_goal : macroGoal(m as MacroDef, goals);
        const unit = isCalories ? 'kcal' : m.unit;
        const color = isCalories ? colors.white : m.style.chip;
        return (
          <Pressable
            key={m.key}
            onPress={() => onOpen(m)}
            accessibilityRole="button"
            accessibilityLabel={`${m.label} ${fmtNum(value)} of ${fmtNum(goal)} ${unit}, breakdown`}
            style={styles.row}
          >
            <View style={styles.labels}>
              <View style={styles.name}>
                <Text style={styles.label}>{m.label}</Text>
                {overLimitWarning(m.key, value, goal) && (
                  <MaterialCommunityIcons name="alert-circle" size={15} color={colors.danger} />
                )}
              </View>
              <Text style={styles.amount}>
                <Text style={styles.value}>{fmtNum(value)}</Text> / {fmtNum(goal)} {unit}
              </Text>
            </View>
            <Bar pct={goal > 0 ? (value / goal) * 100 : 0} color={color} />
          </Pressable>
        );
      })}
    </View>
  );
}

function Bar({ pct, color }: { pct: number; color: string }) {
  const id = `bar${useId().replace(/:/g, '')}`;
  const { base, overflow } = ringLaps(pct);
  return (
    <View style={styles.track}>
      <View style={[styles.fill, { width: `${base}%`, backgroundColor: color }]} />
      {overflow !== null && (
        <View style={[styles.fill, styles.over, { width: `${overflow}%` }]}>
          <Svg width="100%" height="100%">
            <Defs>
              <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={color} />
                <Stop offset="1" stopColor={darken(color, 0.45)} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
          </Svg>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 8, paddingHorizontal: 16, marginBottom: 10 },
  row: { paddingVertical: 8, gap: 7 },
  labels: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  amount: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  value: { fontFamily: fonts.bold, color: colors.text },
  track: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: BAR_HEIGHT / 2 },
  over: { overflow: 'hidden' },
});
