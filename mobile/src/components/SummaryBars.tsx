import { useId, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, fonts, radius } from '../theme';
import { CALORIES_MACRO, fmtNum, macroGoal, overLimitWarning, type CaloriesDef, type MacroDef } from '../macros';
import { ringLaps } from '../ringMath';
import { barText } from '../barLayout';
import { dayBurnedText } from '../weekSummary';
import { FLAME_ICON, PathIcon } from './ProgressRing';
import type { Goals, Nutrition } from '../types/api';

const BAR_HEIGHT = 26;
const AMOUNT_GAP = 6;
// Length of the shadow the second (over-goal) bar casts on the one below.
const SHADOW = 40;
const EXCLAMATION = 'M12 5.5v8M12 18.5v.2';

// History's compact day summary: one row per goal (calories, then each
// tracked macro) with its value against the goal and a progress bar. Past
// the goal the bar stays full and a second bar grows on top from the
// left (like the rings' second lap). Tapping a row opens the breakdown.
// Calories burned that day (from Health), when known, sits centred above
// the calories bar.
export default function SummaryBars({
  total,
  goals,
  tracked,
  onOpen,
  burned,
}: {
  total: Nutrition;
  goals: Goals;
  tracked: MacroDef[];
  onOpen: (m: MacroDef | CaloriesDef) => void;
  burned?: number;
}) {
  const items: (MacroDef | CaloriesDef)[] = [CALORIES_MACRO, ...tracked];
  const burnedText = dayBurnedText(burned);
  return (
    <View style={styles.card}>
      {burnedText && (
        <View style={styles.burnedRow} accessible accessibilityLabel={burnedText}>
          <MaterialCommunityIcons name="run" size={16} color={colors.textMuted} />
          <Text style={styles.burnedText}>{burnedText}</Text>
        </View>
      )}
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
            <Bar
              pct={goal > 0 ? (value / goal) * 100 : 0}
              color={color}
              label={`${m.label} (${unit})`}
              amount={`${fmtNum(value)} / ${fmtNum(goal)}`}
              labelOnFill={isCalories ? colors.ink : m.style.chipFg}
              thumb={
                overLimitWarning(m.key, value, goal) ? (
                  // Drawn rather than the alert-circle font glyph, which sits
                  // off-centre in a disc this small.
                  <View style={[styles.thumb, { backgroundColor: colors.danger }]}>
                    <PathIcon d={EXCLAMATION} size={16} color={colors.white} strokeWidth={3} />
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
function Bar({
  pct,
  color,
  label,
  amount,
  labelOnFill,
  thumb,
}: {
  pct: number;
  color: string;
  label: string;
  amount: string;
  // Name colour where it sits on the fill (the track part uses light text).
  labelOnFill: string;
  thumb: ReactNode;
}) {
  const id = `bar${useId().replace(/:/g, '')}`;
  const [width, setWidth] = useState(0);
  const [amountWidth, setAmountWidth] = useState(0);
  const [labelWidth, setLabelWidth] = useState(0);
  const { base, overflow } = ringLaps(pct);
  // The fill is never narrower than the thumb, so the icon stays on the bar.
  // An empty bar (nothing logged) shows no fill and no icon.
  const empty = !(pct > 0);
  const fillWidth = empty ? 0 : Math.max(BAR_HEIGHT, (width * base) / 100);
  // Name and amount positions, so neither sits under the thumb or the other.
  const layout =
    width > 0 && labelWidth > 0 && amountWidth > 0
      ? barText(width, fillWidth, empty ? 0 : BAR_HEIGHT, labelWidth, amountWidth, AMOUNT_GAP)
      : null;
  return (
    <View style={styles.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {/* Off-screen copies, measured to lay the visible text out. */}
      <Text style={[styles.barLabel, styles.measure]} onLayout={(e) => setLabelWidth(e.nativeEvent.layout.width)} numberOfLines={1}>
        {label}
      </Text>
      <Text style={[styles.barLabel, styles.measure]} onLayout={(e) => setAmountWidth(e.nativeEvent.layout.width)} numberOfLines={1}>
        {amount}
      </Text>
      {/* On the fill, the name is drawn twice: light over the track, and in
          the fill's text colour clipped to the filled part. */}
      {layout && (
        <Text style={[styles.barLabel, { left: layout.labelLeft, color: colors.textMuted }]} numberOfLines={1}>
          {label}
        </Text>
      )}
      {width > 0 && !empty && <View style={[styles.fill, { width: fillWidth, backgroundColor: color }]} />}
      {width > 0 && overflow !== null && (() => {
        // Past the goal a second bar lies on top of the full one. Its end
        // casts a short shadow onto the bar underneath, fading to the right.
        const overWidth = Math.max(BAR_HEIGHT, (width * overflow) / 100);
        const shadowLeft = overWidth - BAR_HEIGHT / 2;
        const shadowWidth = Math.min(SHADOW, width - shadowLeft);
        return (
          <>
            {shadowWidth > 0 && (
              <View style={[styles.shadow, { left: shadowLeft, width: shadowWidth }]} pointerEvents="none">
                <Svg width="100%" height="100%">
                  <Defs>
                    <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
                      <Stop offset="0" stopColor="#000" stopOpacity={0.55} />
                      <Stop offset="1" stopColor="#000" stopOpacity={0} />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
                </Svg>
              </View>
            )}
            <View style={[styles.fill, { width: overWidth, backgroundColor: color }]} />
          </>
        );
      })()}
      {layout?.labelOnFill && (
        <View style={[styles.fill, styles.over, { width: fillWidth }]} pointerEvents="none">
          <Text style={[styles.barLabel, { color: labelOnFill, width }]} numberOfLines={1}>
            {label}
          </Text>
        </View>
      )}
      {width > 0 && !empty && <View style={[styles.thumbSlot, { left: fillWidth - BAR_HEIGHT }]}>{thumb}</View>}
      {layout && (
        <Text
          style={[styles.barLabel, { left: layout.amountLeft, color: layout.amountOnFill ? labelOnFill : colors.textMuted }]}
          numberOfLines={1}
        >
          {amount}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingVertical: 8, paddingHorizontal: 16, marginBottom: 10 },
  burnedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingTop: 6, paddingBottom: 2 },
  burnedText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  row: { paddingVertical: 5 },
  barLabel: {
    position: 'absolute',
    left: 12,
    top: 0,
    lineHeight: BAR_HEIGHT,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  measure: { opacity: 0, left: -1000 },
  track: { height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: colors.surfaceRaised, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: BAR_HEIGHT / 2 },
  over: { overflow: 'hidden' },
  shadow: { position: 'absolute', top: 0, bottom: 0 },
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
