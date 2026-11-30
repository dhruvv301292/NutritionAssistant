import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, numberText, radius } from '../theme';
import { fmtNum, type MacroDef } from '../macros';
import ProgressRing, { PathIcon } from './ProgressRing';

type Props = {
  macro: MacroDef;
  value: number;
  goal: number;
  fullWidth?: boolean; // last tile of an odd count spans both columns
  onPress?: () => void;
};

export default function MacroTile({ macro, value, goal, fullWidth, onPress }: Props) {
  const s = macro.style;
  const left = goal - value;
  const subText =
    (left >= 0
      ? `${fmtNum(left)} ${macro.unit}${macro.key === 'sodium' ? ' under limit' : ' left'}`
      : `${fmtNum(-left)} ${macro.unit} over`) + ` · of ${fmtNum(goal)}`;
  const pct = goal > 0 ? (value / goal) * 100 : 0;
  // Fixed sizes rather than adjustsFontSizeToFit: that measures while a
  // pager page is still off-screen (width 0) and shrinks the text to nothing.
  // Half-width tiles step down for longer values like "150g".
  const valueText = `${fmtNum(value)}${macro.unit}`;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${macro.label} breakdown`}
      style={[styles.tile, fullWidth ? styles.full : styles.half, { backgroundColor: s.tileBg }]}
    >
      <View>
        <Text style={[styles.label, { color: s.fg }]}>{macro.label}</Text>
        <Text style={[styles.sub, { color: s.sub }]} numberOfLines={1}>
          {subText}
        </Text>
      </View>
      <View style={styles.bottomRow}>
        <Text style={[styles.value, valueText.length > 3 && !fullWidth && styles.valueSmall, { color: s.fg }]} numberOfLines={1}>
          {valueText}
        </Text>
        <ProgressRing size={58} radius={24} strokeWidth={4} pct={pct} color={s.ring} discColor={colors.white}>
          {s.icon && (
            // Scale the stroke down for larger icons so every icon keeps the
            // same on-screen line weight (2.1 units at 22pt).
            <PathIcon d={s.icon} size={s.iconSize ?? 22} color={colors.ink} strokeWidth={(2.1 * 22) / (s.iconSize ?? 22)} />
          )}
        </ProgressRing>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderRadius: radius.lg,
    paddingTop: 16,
    paddingRight: 14,
    paddingBottom: 14,
    paddingLeft: 18,
    minHeight: 168,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  // Two columns with a 10pt gap.
  // Two per row: each grows to fill half the row minus the 10pt gap.
  half: { flexGrow: 1, flexBasis: '40%' },
  full: { width: '100%' },
  label: { fontFamily: fonts.bold, fontSize: 20, letterSpacing: -0.4 },
  sub: { fontFamily: fonts.medium, fontSize: 13, marginTop: 2 },
  bottomRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
  value: { flexShrink: 1, fontFamily: fonts.extraBold, ...numberText(38), lineHeight: 40 },
  valueSmall: { ...numberText(30), lineHeight: 34 },
});
