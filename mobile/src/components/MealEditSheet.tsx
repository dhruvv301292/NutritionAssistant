import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import EditorSheet from './EditorSheet';
import NutritionTags from './NutritionTags';
import QuantityEditorSheet from './QuantityEditorSheet';
import ValuesEditorSheet from './ValuesEditorSheet';
import { useCookedEditors } from './CookedEditors';
import { cookedLine, isCookedVersion } from '../cooked';
import { updateMeal } from '../api/client';
import { haptics } from '../haptics';
import { fmtNum } from '../macros';
import { allFoodsLoaded, moveBody, rowsFromMeal, withCorrectedFood } from '../mealDrag';
import { RECIPE_VALUES_NOTICE, amountChipText, mealTotal, valuesChipText, type ResultRow } from '../resultRows';
import { fonts, radius, useColors, makeStyles } from '../theme';
import type { MealLog, TrackedMacro } from '../types/api';

// Edit a logged meal: each food's amount (this meal only, saved with Save)
// and its macros (saved straight away by the values editor as the user's
// own version of the food, which every meal of theirs then uses).
export default function MealEditSheet({
  meal,
  trackedMacros,
  onClose,
}: {
  meal: MealLog | null;
  trackedMacros: TrackedMacro[];
  // changed: something was saved (amounts or a food's macros); reload the day.
  onClose: (changed: boolean) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [editing, setEditing] = useState<{ key: string; kind: 'amount' | 'values' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows(meal ? rowsFromMeal(meal) : []);
    setEditing(null);
    setSaving(false);
    setChanged(false);
    setError(null);
  }, [meal]);

  const cooked = useCookedEditors<string>(trackedMacros, (key, food) => {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, food } : r)));
    setChanged(true);
  });

  const total = mealTotal(rows);
  const title = meal?.title || rows.map((r) => r.name).join(', ');
  const editingRow = rows.find((r) => r.key === editing?.key) ?? null;
  // Saving without a food that didn't load would drop it from the meal.
  const complete = !!meal && allFoodsLoaded(meal);

  async function save() {
    if (!meal || saving || !complete) return;
    setSaving(true);
    setError(null);
    try {
      await updateMeal(meal.id, moveBody(meal.slot, rows));
      haptics.success();
      onClose(true);
    } catch {
      setError("Couldn't save. Try again.");
      setSaving(false);
    }
  }

  const close = () => {
    if (!saving) onClose(changed);
  };

  return (
    <EditorSheet visible={!!meal} title="Edit meal" onClose={close}>
      <View style={styles.card}>
        <View style={styles.head}>
          <Text style={styles.mealTitle} numberOfLines={2}>
            {title}
          </Text>
          <Text style={styles.kcal}>{fmtNum(total.calories)} kcal</Text>
        </View>
        <NutritionTags nutrition={total} trackedMacros={trackedMacros} hideCalories />
        <View style={styles.items}>
          {rows.map((row) => (
            <View key={row.key} style={styles.item}>
              <Text style={styles.itemName} numberOfLines={2}>
                {row.name}
              </Text>
              <View style={styles.chips}>
                <Pressable
                  onPress={() => setEditing({ key: row.key, kind: 'amount' })}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel={`Change amount of ${row.name}`}
                  style={styles.chip}
                >
                  <Text style={styles.chipText}>{amountChipText(row)} ✎</Text>
                </Pressable>
                {row.food && (
                  <Pressable
                    onPress={() =>
                      row.food?.is_recipe
                        ? Alert.alert('Recipe', RECIPE_VALUES_NOTICE)
                        : row.food && isCookedVersion(row.food)
                          ? cooked.editRawLabel(row.key, row)
                          : setEditing({ key: row.key, kind: 'values' })
                    }
                    disabled={saving}
                    accessibilityRole="button"
                    accessibilityLabel={`Correct the nutrition values of ${row.name}`}
                    style={styles.chip}
                  >
                    <Text style={styles.chipText}>{row.food.is_recipe ? 'Recipe' : `${valuesChipText(row.food)} ✎`}</Text>
                  </Pressable>
                )}
              </View>
              {row.food && isCookedVersion(row.food) && (
                <Pressable
                  onPress={() => row.food && cooked.editRatio(row.key, row.food)}
                  disabled={saving}
                  accessibilityRole="button"
                  accessibilityLabel={`Change cooked ratio of ${row.name}`}
                >
                  <Text style={styles.cookedLine}>{cookedLine(row.food)}</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      </View>

      {!complete && <Text style={styles.error}>Couldn't load every food in this meal.</Text>}
      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.buttons}>
        <Pressable onPress={close} disabled={saving} accessibilityRole="button" style={[styles.button, styles.secondary]}>
          <Text style={styles.secondaryText}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={save}
          disabled={saving || !complete}
          accessibilityRole="button"
          style={[styles.button, styles.primary, !complete && { opacity: 0.4 }]}
        >
          {saving ? <ActivityIndicator color={colors.onContrast} /> : <Text style={styles.primaryText}>Save</Text>}
        </Pressable>
      </View>

      <QuantityEditorSheet
        row={editing?.kind === 'amount' ? editingRow : null}
        onClose={() => setEditing(null)}
        onDone={(quantity) => {
          setRows((rs) => rs.map((r) => (r.key === editing?.key ? { ...r, quantity } : r)));
          setEditing(null);
        }}
      />
      <ValuesEditorSheet
        row={editing?.kind === 'values' ? editingRow : null}
        trackedMacros={trackedMacros}
        onClose={() => setEditing(null)}
        onSaved={(food) => {
          const oldId = editingRow?.food?.id;
          setRows((rs) => (oldId === undefined ? rs : withCorrectedFood(rs, oldId, food)));
          setChanged(true);
          setEditing(null);
        }}
      />
      {cooked.sheets}
    </EditorSheet>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  mealTitle: { flex: 1, fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
  kcal: { fontFamily: fonts.extraBold, fontSize: 18, color: colors.text, fontVariant: ['tabular-nums'] },
  items: { gap: 12, marginTop: 4, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  item: { gap: 6 },
  itemName: { fontFamily: fonts.medium, fontSize: 15, color: colors.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: 12 },
  chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] },
  cookedLine: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted },
  error: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger, marginTop: 10 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 16 },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: radius.pill },
  secondary: { backgroundColor: colors.surfaceRaised },
  secondaryText: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  primary: { backgroundColor: colors.contrast },
  primaryText: { fontFamily: fonts.bold, fontSize: 16, color: colors.onContrast },
}));
