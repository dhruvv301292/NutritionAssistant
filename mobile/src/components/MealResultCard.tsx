import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { Feather } from '@expo/vector-icons';
import { sourceLabel } from '../lookupSource';
import { fonts, numberText, radius, useColors, makeStyles } from '../theme';
import { RECIPE_VALUES_NOTICE, amountChipText, basisLabel, canLog, macroLine, mealTotal, valuesChipText, type ResultRow } from '../resultRows';
import { macroDef } from '../macros';
import { cookedLine, isCookedVersion } from '../cooked';
import type { Candidate, TrackedMacro } from '../types/api';
import MinusButton from './MinusButton';
import NutritionTags from './NutritionTags';

type Props = {
  rows: ResultRow[];
  trackedMacros: TrackedMacro[];
  slotLabel: string;
  saving: boolean;
  onEditQuantity: (row: ResultRow) => void;
  onEditValues: (row: ResultRow) => void;
  // Cooked versions only: change the cooked ÷ raw ratio.
  onEditRatio: (row: ResultRow) => void;
  onRemove: (row: ResultRow) => void;
  onPickCandidate: (row: ResultRow, candidate: Candidate) => void;
  onLog: () => void;
  // Throw the whole card away (and describe the meal again).
  onDiscard?: () => void;
};

// Layout B from the approved mockup: total kcal, meal macro chips (follow
// Goals), then one row per food with an amount chip, a per-100 values chip
// and a − button, and a Log button.
export default function MealResultCard({
  rows,
  trackedMacros,
  slotLabel,
  saving,
  onEditQuantity,
  onEditValues,
  onEditRatio,
  onRemove,
  onPickCandidate,
  onLog,
  onDiscard,
}: Props) {
  const colors = useColors();
  const styles = useStyles();
  const total = mealTotal(rows);
  const logEnabled = canLog(rows) && !saving;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.total}>{Math.round(total.calories)} kcal</Text>
        {onDiscard && (
          <Pressable
            onPress={onDiscard}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Discard this meal and describe it again"
            hitSlop={8}
            style={styles.discard}
          >
            <Feather name="x" size={16} color={colors.text} />
          </Pressable>
        )}
      </View>
      <View style={styles.totalChips}>
        <NutritionTags nutrition={total} trackedMacros={trackedMacros} size="sm" hideCalories />
      </View>

      {rows.length === 0 && <Text style={styles.empty}>All foods removed.</Text>}

      {rows.map((row) => (
        <View key={row.key} style={styles.row}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.name} numberOfLines={2}>
              {row.food?.name ?? row.name}
            </Text>
            {row.food && <Text style={styles.source}>{sourceLabel(row.food, row.isDraft)}</Text>}

            {row.candidates && !row.food ? (
              <>
                <Text style={styles.note}>Which one did you mean?</Text>
                <View style={styles.chips}>
                  {row.candidates.map((c) => (
                    <Pressable
                      key={c.food.id}
                      onPress={() => onPickCandidate(row, c)}
                      disabled={!!c.error}
                      style={[styles.chip, styles.pickChip, c.error ? { opacity: 0.4 } : null]}
                    >
                      <Text style={styles.chipText}>{c.food.name}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            ) : row.food ? (
              <View style={styles.chips}>
                <Pressable
                  onPress={() => onEditQuantity(row)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit amount of ${row.food.name}`}
                  style={styles.chip}
                >
                  <Text style={[styles.chipText, row.quantity > 0 ? null : styles.chipTextError]}>
                    {amountChipText(row)} ✎
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => (row.food?.is_recipe ? Alert.alert('Recipe', RECIPE_VALUES_NOTICE) : onEditValues(row))}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit nutrition values of ${row.food.name}`}
                  style={styles.chip}
                >
                  <Text style={styles.chipText}>{row.food.is_recipe ? 'Recipe' : `${valuesChipText(row.food)} ✎`}</Text>
                </Pressable>
              </View>
            ) : null}
            {row.food && isCookedVersion(row.food) ? (
              <Pressable
                onPress={() => onEditRatio(row)}
                accessibilityRole="button"
                accessibilityLabel={`Change cooked ratio of ${row.food.name}`}
              >
                <Text style={styles.cookedLine}>{cookedLine(row.food)}</Text>
              </Pressable>
            ) : null}
            {row.food ? (
              <View style={styles.macroLine}>
                {macroLine(row.food, trackedMacros).map((m) => (
                  <Text key={m.key} style={styles.macroItem}>
                    <Text style={[styles.macroLabel, { color: macroLabelColor(m.key) }]}>{m.label}</Text> {m.value}
                  </Text>
                ))}
                <Text style={styles.macroPer}>{basisLabel(row.food)}</Text>
              </View>
            ) : null}
            {!row.food && !row.candidates ? (
              <Text style={styles.note}>Couldn't find this food. Remove it or describe it differently.</Text>
            ) : null}
          </View>
          <MinusButton onPress={() => onRemove(row)} accessibilityLabel={`Remove ${row.food?.name ?? row.name}`} />
        </View>
      ))}

      <Pressable
        onPress={onLog}
        disabled={!logEnabled}
        accessibilityRole="button"
        style={[styles.logButton, !logEnabled && { opacity: 0.4 }]}
      >
        {saving ? <ActivityIndicator color={colors.onContrast} /> : <Text style={styles.logText}>Log to {slotLabel.toLowerCase()}</Text>}
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 14, alignSelf: 'stretch' },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  discard: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  total: { fontFamily: fonts.extraBold, ...numberText(30), lineHeight: 34, color: colors.text },
  totalChips: { marginTop: 8, marginBottom: 6 },
  empty: { fontFamily: fonts.regular, fontSize: 14, color: colors.textFaint, paddingVertical: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  name: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.text, marginBottom: 7 },
  source: { fontFamily: fonts.regular, fontSize: 11.5, color: colors.textFaint, marginTop: -4, marginBottom: 7 },
  note: { fontFamily: fonts.regular, fontSize: 13, color: colors.accent, marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingVertical: 5, paddingHorizontal: 10 },
  pickChip: { borderWidth: 1, borderColor: colors.textFaint },
  chipText: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.text, fontVariant: ['tabular-nums'] },
  chipTextError: { color: colors.danger },
  macroLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 2, marginTop: 7, paddingLeft: 2 },
  macroItem: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text, fontVariant: ['tabular-nums'] },
  macroLabel: { fontFamily: fonts.bold },
  macroPer: { fontFamily: fonts.regular, fontSize: 12, color: colors.textFaint },
  cookedLine: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted, marginTop: 6 },
  logButton: {
    marginTop: 12,
    backgroundColor: colors.contrast,
    borderRadius: radius.pill,
    paddingVertical: 13,
    alignItems: 'center',
  },
  logText: { fontFamily: fonts.bold, fontSize: 15, color: colors.onContrast },
}));

// Macro letters use the same colours as the dashboard tiles; the colours
// that are too dark on the card use their lighter tile ring colour.
function macroLabelColor(key: TrackedMacro): string {
  const style = macroDef(key).style;
  return key === 'protein' ? '#5b8cff' : key === 'sodium' ? '#b98be6' : style.chip;
}
