import { StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { fonts, numberText, radius, useColors, makeStyles } from '../theme';
import { fmtNum, overLimitWarning, tileDanger, type MacroDef } from '../macros';
import ProgressRing, { PathIcon, WarningIcon } from './ProgressRing';
import LatticeTexture from './LatticeTexture';
import WatercolorWash from './WatercolorWash';

type Props = {
  macro: MacroDef;
  value: number;
  goal: number;
  fullWidth?: boolean; // alone in its row (sodium, or a tile without a partner)
  onPress?: () => void;
  // Current time on Today; omitted for past days (skips time-based glows).
  now?: Date;
};

export default function MacroTile({ macro, value, goal, fullWidth, onPress, now }: Props) {
  const colors = useColors();
  const styles = useStyles();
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
  const danger = tileDanger(macro.key, value, goal, now ?? null);
  const warn = overLimitWarning(macro.key, value, goal);

  return (
    // The red glow sits on a wrapper: the tile clips its content, which
    // would also clip a shadow drawn on the tile itself.
    <View style={[fullWidth ? styles.full : styles.half, danger && styles.dangerGlow]}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${macro.label} breakdown${danger ? ', needs attention' : ''}`}
        style={[styles.tile, { backgroundColor: s.tileBg }, danger && styles.dangerBorder]}
      >
      {s.texture === 'lattice' && <LatticeTexture />}
      {s.texture === 'wash' && <WatercolorWash />}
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
        <ProgressRing size={58} radius={24} strokeWidth={4} pct={pct} color={s.ring} discColor={colors.contrast}>
          {warn ? (
            <WarningIcon size={44} color={colors.danger} />
          ) : s.icon && (
            // Scale the stroke down for larger icons so every icon keeps the
            // same on-screen line weight (2.1 units at 22pt).
            <PathIcon d={s.icon} size={s.iconSize ?? 22} color={colors.onContrast} strokeWidth={(2.1 * 22) / (s.iconSize ?? 22)} />
          )}
        </ProgressRing>
      </View>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  tile: {
    borderRadius: radius.lg,
    paddingTop: 16,
    paddingRight: 14,
    paddingBottom: 14,
    paddingLeft: 18,
    minHeight: 168,
    flexGrow: 1,
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  // Two per row: each takes half the row minus the 10pt gap.
  half: { flex: 1 },
  full: { width: '100%' },
  dangerGlow: {
    borderRadius: radius.lg,
    shadowColor: colors.danger,
    shadowOpacity: 0.9,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 10,
  },
  dangerBorder: { borderWidth: 1.5, borderColor: colors.danger },
  label: { fontFamily: fonts.bold, fontSize: 20, letterSpacing: -0.4 },
  sub: { fontFamily: fonts.medium, fontSize: 13, marginTop: 2 },
  bottomRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
  value: { flexShrink: 1, fontFamily: fonts.extraBold, ...numberText(38), lineHeight: 40 },
  valueSmall: { ...numberText(30), lineHeight: 34 },
}));
