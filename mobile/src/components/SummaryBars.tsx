import { useId, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors, fonts, radius } from '../theme';
import { CALORIES_MACRO, fmtNum, macroGoal, overLimitWarning, type CaloriesDef, type MacroDef } from '../macros';
import { darken, ringLaps } from '../ringMath';
import { FLAME_ICON, PathIcon, WarningIcon } from './ProgressRing';
import type { Goals, Nutrition } from '../types/api';

const BAR_HEIGHT = 22;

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
              <Text style={styles.label}>{m.label}</Text>
              <Text style={styles.amount}>
                <Text style={styles.value}>{fmtNum(value)}</Text> / {fmtNum(goal)} {unit}
              </Text>
            </View>
            <Bar
              pct={goal > 0 ? (value / goal) * 100 : 0}
              color={color}
              thumb={
                overLimitWarning(m.key, value, goal) ? (
                  <View style={[styles.thumb, { backgroundColor: colors.white }]}>
                    <WarningIcon size={BAR_HEIGHT + 2} color={colors.danger} />
                  </View>
                ) : isCalories ? (
                  <View style={[styles.thumb, { backgroundColor: colors.ink }]}>
                    <PathIcon d={FLAME_ICON} size={13} color={colors.white} strokeWidth={2.4} />
                  </View>
                ) : (
                  <View style={[styles.thumb, { backgroundColor: colors.white }]}>
                    {m.style.icon && <PathIcon d={m.style.icon} size={13} color={colors.ink} strokeWidth={2.4} />}
                  </View>
                )
              }
            />
          </Pressable>
        );
      })}
    </View>
  );
}

// A thick bar with the macro's icon riding at the end of the fill.
function Bar({ pct, color, thumb }: { pct: number; color: string; thumb: ReactNode }) {
  const id = `bar${useId().replace(/:/g, '')}`;
  const [width, setWidth] = useState(0);
  const { base, overflow } = ringLaps(pct);
  // The fill is never narrower than the thumb, so the icon stays on the bar.
  const fillWidth = Math.max(BAR_HEIGHT, (width * base) / 100);
  return (
    <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 && <View style={[styles.fill, { width: fillWidth, backgroundColor: color }]} />}
      {width > 0 && overflow !== null && (
        <View style={[styles.fill, styles.over, { width: (width * overflow) / 100 }]}>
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
      {width > 0 && <View style={[styles.thumbSlot, { left: fillWidth - BAR_HEIGHT }]}>{thumb}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 8, paddingHorizontal: 16, marginBottom: 10 },
  row: { paddingVertical: 8, gap: 7 },
  labels: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  label: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  amount: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  value: { fontFamily: fonts.bold, color: colors.text },
  track: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: BAR_HEIGHT / 2 },
  over: { overflow: 'hidden' },
  thumbSlot: { position: 'absolute', top: 0, width: BAR_HEIGHT, height: BAR_HEIGHT },
  thumb: {
    width: BAR_HEIGHT,
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
