import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, numberText, radius } from '../theme';
import { fmtNum } from '../macros';
import ProgressRing, { FLAME_ICON, PathIcon } from './ProgressRing';

type Props = {
  calories: number;
  goal: number;
  onPress?: () => void;
};

export default function CaloriesCard({ calories, goal, onPress }: Props) {
  const remaining = goal - calories;
  const remainingText = remaining >= 0 ? `${fmtNum(remaining)} kcal left` : `${fmtNum(-remaining)} kcal over`;
  const pct = goal > 0 ? (calories / goal) * 100 : 0;

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Calories breakdown" style={styles.card}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.label}>Calories</Text>
        <Text style={[styles.sub, remaining < 0 && styles.over]}>{remainingText}</Text>
        <View style={styles.valueRow}>
          <Text style={styles.value}>{fmtNum(calories)}</Text>
          <Text style={styles.goal}>/ {fmtNum(goal)} kcal</Text>
        </View>
      </View>
      <ProgressRing size={84} radius={34} strokeWidth={6} pct={pct} color={colors.white} discColor={colors.ink}>
        <PathIcon d={FLAME_ICON} size={24} color={colors.white} strokeWidth={2.2} />
      </ProgressRing>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    paddingVertical: 18,
    paddingRight: 18,
    paddingLeft: 20,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  label: { fontFamily: fonts.bold, fontSize: 20, letterSpacing: -0.4, color: colors.ink },
  sub: { fontFamily: fonts.medium, fontSize: 13, color: colors.inkMuted, marginTop: 2 },
  over: { color: '#d70015' },
  valueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 14 },
  value: { fontFamily: fonts.extraBold, ...numberText(54), lineHeight: 54, color: colors.ink },
  goal: { fontFamily: fonts.medium, fontSize: 15, color: colors.inkMuted },
});
