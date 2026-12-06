import { StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { fonts, numberText, radius, useColors, makeStyles } from '../theme';
import { caloriesDanger, fmtNum, overLimitWarning } from '../macros';
import ProgressRing, { FLAME_ICON, PathIcon, WarningIcon } from './ProgressRing';

type Props = {
  calories: number;
  goal: number;
  onPress?: () => void;
};

export default function CaloriesCard({ calories, goal, onPress }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = goal - calories;
  const remainingText = remaining >= 0 ? `${fmtNum(remaining)} kcal left` : `${fmtNum(-remaining)} kcal over`;
  const pct = goal > 0 ? (calories / goal) * 100 : 0;
  const danger = caloriesDanger(calories, goal);
  const warn = overLimitWarning('calories', calories, goal);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Calories breakdown${danger ? ', needs attention' : ''}`}
      style={[styles.card, danger && styles.danger]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.label}>Calories</Text>
        <Text style={[styles.sub, remaining < 0 && styles.over]}>{remainingText}</Text>
        <View style={styles.valueRow}>
          <Text style={styles.value}>{fmtNum(calories)}</Text>
          <Text style={styles.goal}>/ {fmtNum(goal)} kcal</Text>
        </View>
      </View>
      <ProgressRing size={84} radius={34} strokeWidth={6} pct={pct} color={colors.contrast} discColor={colors.onContrast}>
        {warn ? (
          <WarningIcon size={64} color={colors.danger} />
        ) : (
          <PathIcon d={FLAME_ICON} size={24} color={colors.contrast} strokeWidth={2.2} />
        )}
      </ProgressRing>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.contrast,
    borderRadius: radius.lg,
    paddingVertical: 18,
    paddingRight: 18,
    paddingLeft: 20,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  // Same red glow as the macro tiles (MacroTile dangerGlow/dangerBorder).
  danger: {
    borderWidth: 1.5,
    borderColor: colors.danger,
    shadowColor: colors.danger,
    shadowOpacity: 0.9,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  label: { fontFamily: fonts.bold, fontSize: 20, letterSpacing: -0.4, color: colors.onContrast },
  sub: { fontFamily: fonts.medium, fontSize: 13, color: colors.onContrastMuted, marginTop: 2 },
  over: { color: colors.scheme === 'light' ? '#ff453a' : '#d70015' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 14 },
  value: { fontFamily: fonts.extraBold, ...numberText(54), lineHeight: 54, color: colors.onContrast },
  goal: { fontFamily: fonts.medium, fontSize: 15, color: colors.onContrastMuted },
}));
