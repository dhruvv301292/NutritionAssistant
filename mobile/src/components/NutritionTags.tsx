import { StyleSheet, Text, View } from 'react-native';
import { fonts, radius, useColors } from '../theme';
import { MACROS } from '../macros';
import type { Nutrition, TrackedMacro } from '../types/api';

const SHORT_LABEL: Record<TrackedMacro, string> = { protein: 'P', carbs: 'C', fat: 'F', fiber: 'Fb', sodium: 'Na' };
// Chips read in the same order as the design: P, C, F, Fb, then Na.
const CHIP_ORDER: TrackedMacro[] = ['protein', 'carbs', 'fat', 'fiber', 'sodium'];

type Props = {
  nutrition: Nutrition;
  // Which macro chips to show alongside calories (always shown). Omit to
  // show the default set (protein/carbs/fat).
  trackedMacros?: TrackedMacro[];
  size?: 'md' | 'sm';
  // The result card shows calories as a big number above the chips.
  hideCalories?: boolean;
};

export default function NutritionTags({ nutrition, trackedMacros = ['protein', 'carbs', 'fat'], size = 'md', hideCalories }: Props) {
  const colors = useColors();
  const sm = size === 'sm';
  return (
    <View style={[styles.row, sm && { gap: 5 }]}>
      {!hideCalories && <Chip text={`${Math.round(nutrition.calories)} kcal`} bg={colors.contrast} fg={colors.onContrast} sm={sm} />}
      {CHIP_ORDER.filter((k) => trackedMacros.includes(k)).map((k) => {
        const m = MACROS.find((d) => d.key === k)!;
        const v = nutrition[k];
        const text = k === 'sodium' ? `${SHORT_LABEL[k]} ${Math.round(v)}mg` : `${SHORT_LABEL[k]} ${Math.round(v)}g`;
        return <Chip key={k} text={text} bg={m.style.chip} fg={m.style.chipFg} sm={sm} />;
      })}
    </View>
  );
}

function Chip({ text, bg, fg, sm }: { text: string; bg: string; fg: string; sm: boolean }) {
  return (
    <View style={[styles.chip, sm && styles.chipSm, { backgroundColor: bg }]}>
      <Text style={[styles.chipText, sm && { fontSize: 12 }, { color: fg }]}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  chipSm: { paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontFamily: fonts.bold, fontSize: 12.5, fontVariant: ['tabular-nums'], letterSpacing: -0.3 },
});
