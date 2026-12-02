import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, radius } from '../theme';
import { CALORIES_MACRO, fmtNum, macroGoal, overLimitWarning, type CaloriesDef, type MacroDef } from '../macros';
import type { Goals, Nutrition } from '../types/api';
import ProgressRing, { FLAME_ICON, PathIcon, WarningIcon } from './ProgressRing';

const RING = 46;

// History's compact day summary: one card with a ring per goal (calories,
// then each tracked macro), its value and label. Tapping a ring opens the
// same breakdown sheet as Today's tiles.
export default function SummaryRings({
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
  // Six rings (every macro on) leave ~59pt each: use a smaller fixed size
  // rather than adjustsFontSizeToFit, which measures wrong on off-screen
  // pager pages and shrinks the text to nothing.
  const crowded = items.length > 5;
  return (
    <View style={styles.card}>
      {items.map((m) => {
        const value = total[m.key];
        const goal = m.key === 'calories' ? goals.calorie_goal : macroGoal(m as MacroDef, goals);
        const pct = goal > 0 ? (value / goal) * 100 : 0;
        const isCalories = m.key === 'calories';
        const warn = overLimitWarning(m.key, value, goal);
        const s = m.style;
        return (
          <Pressable
            key={m.key}
            onPress={() => onOpen(m)}
            accessibilityRole="button"
            accessibilityLabel={`${m.label} ${fmtNum(value)}${isCalories ? ' kcal' : m.unit}, breakdown`}
            style={styles.item}
          >
            <ProgressRing
              size={RING}
              radius={19}
              strokeWidth={3.5}
              pct={pct}
              color={isCalories ? colors.white : s.ring}
              discColor={isCalories ? colors.ink : colors.white}
            >
              {warn ? (
                <WarningIcon size={34} color={colors.danger} />
              ) : isCalories ? (
                <PathIcon d={FLAME_ICON} size={16} color={colors.white} strokeWidth={2.4} />
              ) : (
                s.icon && <PathIcon d={s.icon} size={16} color={colors.ink} strokeWidth={2.4} />
              )}
            </ProgressRing>
            <Text style={[styles.value, crowded && styles.valueSmall]} numberOfLines={1}>
              {fmtNum(value)}
              {isCalories ? '' : m.unit}
            </Text>
            <Text style={styles.label} numberOfLines={1}>
              {isCalories ? 'kcal' : m.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 6,
    marginBottom: 10,
  },
  item: { flex: 1, alignItems: 'center', gap: 6, minWidth: 0 },
  value: { fontFamily: fonts.bold, fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] },
  valueSmall: { fontSize: 12 },
  label: { fontFamily: fonts.medium, fontSize: 11, color: colors.textMuted, marginTop: -4 },
});
