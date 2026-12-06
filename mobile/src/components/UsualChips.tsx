import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pressable from './HapticPressable';
import { fonts, radius, useColors, makeStyles } from '../theme';
import { packRows } from '../suggestions';
import type { Suggestion } from '../types/api';

const GAP = 6;

type Props = {
  items: Suggestion[];
  isOn: (foodId: number) => boolean;
  locked: boolean;
  onToggle: (s: Suggestion) => void;
};

// The usual-food checkboxes: names are always shown in full, and two share
// a row only when both fit. Each chip's natural width is measured off-screen
// first, then the chips are packed into rows.
export default function UsualChips({ items, isOn, locked, onToggle }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const [rowWidth, setRowWidth] = useState(0);
  const [widths, setWidths] = useState<Record<number, number>>({});
  const measured = rowWidth > 0 && items.every((s) => widths[s.food.id] != null);
  const rows = measured
    ? packRows(items.map((s) => widths[s.food.id]), rowWidth, GAP)
    : items.map((_, i) => [i]);

  function chip(s: Suggestion, measure = false) {
    const on = isOn(s.food.id);
    return (
      <Pressable
        key={s.food.id}
        onPress={() => onToggle(s)}
        haptic="select"
        disabled={locked || measure}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on, disabled: locked }}
        accessibilityElementsHidden={measure}
        importantForAccessibility={measure ? 'no-hide-descendants' : 'auto'}
        onLayout={
          measure
            ? (e) => {
                const w = Math.ceil(e.nativeEvent.layout.width);
                setWidths((prev) => (prev[s.food.id] === w ? prev : { ...prev, [s.food.id]: w }));
              }
            : undefined
        }
        style={[styles.chip, on && styles.chipOn, locked && !measure && { opacity: 0.5 }]}
      >
        <Feather name={on ? 'check-square' : 'square'} size={15} color={on ? colors.onContrast : colors.textMuted} />
        <Text style={[styles.text, on && styles.textOn]}>{s.food.name}</Text>
      </Pressable>
    );
  }

  return (
    <View style={styles.list} onLayout={(e) => setRowWidth(Math.floor(e.nativeEvent.layout.width))}>
      {/* Off-screen copies at their natural width, for measuring. */}
      <View style={styles.measure} pointerEvents="none">
        {items.map((s) => (
          <View key={s.food.id} style={styles.measureItem}>
            {chip(s, true)}
          </View>
        ))}
      </View>
      {rows.map((row, ri) => (
        <View key={ri} style={styles.row}>
          {row.map((i) => chip(items[i]))}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  list: { gap: GAP },
  row: { flexDirection: 'row', gap: GAP },
  measure: { position: 'absolute', left: 0, top: 0, width: 10000, opacity: 0 },
  measureItem: { flexDirection: 'row', alignItems: 'flex-start' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '100%',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.contrast },
  text: { flexShrink: 1, fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  textOn: { color: colors.onContrast },
}));
