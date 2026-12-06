import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import EditorSheet from './EditorSheet';
import NutritionTags from './NutritionTags';
import QuantityEditorSheet from './QuantityEditorSheet';
import { saveMeal, updateMeal } from '../api/client';
import { haptics } from '../haptics';
import { fmtNum } from '../macros';
import { dateKey } from '../dateUtils';
import { SLOT_LABEL } from '../slots';
import { allFoodsLoaded, copyItems, copyLoggedAt, moveBody, rowsFromMeal } from '../mealDrag';
import { amountChipText, mealTotal, type ResultRow } from '../resultRows';
import { fonts, radius, useColors, makeStyles } from '../theme';
import type { MealLog, Slot, TrackedMacro } from '../types/api';

// Opens when a dragged meal is dropped on another slot: shows the meal with
// each food's amount (editable; macros aren't), then moves it there or
// saves a copy there.
export default function MoveCopySheet({
  meal,
  to,
  day,
  trackedMacros,
  onClose,
  onDone,
}: {
  meal: MealLog | null;
  to: Slot | null;
  day: string; // the day being shown (YYYY-MM-DD); copies stay on it
  trackedMacros: TrackedMacro[];
  onClose: () => void;
  onDone: () => void; // saved; reload the day
}) {
  const colors = useColors();
  const styles = useStyles();
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState<'move' | 'copy' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setRows(meal ? rowsFromMeal(meal) : []);
    setEditing(null);
    setSaving(null);
    setError(null);
  }, [meal]);

  const visible = !!meal && !!to;
  const total = mealTotal(rows);
  const title = meal?.title || rows.map((r) => r.name).join(', ');
  const editingRow = rows.find((r) => r.key === editing) ?? null;
  // Saving without a food that didn't load would drop it from the meal.
  const complete = !!meal && allFoodsLoaded(meal);
  const blocked = !!saving || !complete;

  async function commit(kind: 'move' | 'copy') {
    if (!meal || !to || blocked) return;
    setSaving(kind);
    setError(null);
    try {
      if (kind === 'move') await updateMeal(meal.id, moveBody(to, rows));
      else await saveMeal(copyItems(rows), to, copyLoggedAt(day, dateKey(new Date())));
      haptics.success();
      onDone();
    } catch {
      setError("Couldn't save. Try again.");
      setSaving(null);
    }
  }

  return (
    <EditorSheet
      visible={visible}
      title={to ? `Move or copy to ${SLOT_LABEL[to]}?` : ''}
      onClose={saving ? () => {} : onClose}
    >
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
            <View key={row.key} style={styles.itemRow}>
              <Text style={styles.itemName} numberOfLines={2}>
                {row.name}
              </Text>
              <Pressable
                onPress={() => setEditing(row.key)}
                disabled={!!saving}
                accessibilityRole="button"
                accessibilityLabel={`Change amount of ${row.name}`}
                style={styles.chip}
              >
                <Text style={styles.chipText}>{amountChipText(row)} ✎</Text>
              </Pressable>
            </View>
          ))}
        </View>
      </View>

      {!complete && <Text style={styles.error}>Couldn't load every food in this meal.</Text>}
      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.buttons}>
        <Pressable
          onPress={() => commit('move')}
          disabled={blocked}
          accessibilityRole="button"
          style={[styles.button, styles.secondary, !complete && styles.off]}
        >
          {saving === 'move' ? <ActivityIndicator color={colors.text} /> : <Text style={styles.secondaryText}>Move</Text>}
        </Pressable>
        <Pressable
          onPress={() => commit('copy')}
          disabled={blocked}
          accessibilityRole="button"
          style={[styles.button, styles.primary, !complete && styles.off]}
        >
          {saving === 'copy' ? <ActivityIndicator color={colors.onContrast} /> : <Text style={styles.primaryText}>Copy</Text>}
        </Pressable>
      </View>
      <Pressable onPress={onClose} disabled={!!saving} accessibilityRole="button" style={styles.cancel}>
        <Text style={styles.cancelText}>Cancel</Text>
      </Pressable>

      <QuantityEditorSheet
        row={editingRow}
        onClose={() => setEditing(null)}
        onDone={(quantity) => {
          setRows((rs) => rs.map((r) => (r.key === editing ? { ...r, quantity } : r)));
          setEditing(null);
        }}
      />
    </EditorSheet>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 16, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 },
  mealTitle: { flex: 1, fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
  kcal: { fontFamily: fonts.extraBold, fontSize: 18, color: colors.text, fontVariant: ['tabular-nums'] },
  items: { gap: 8, marginTop: 4, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  itemName: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.text },
  chip: { backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: 12 },
  chipText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] },
  error: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger, marginTop: 10 },
  buttons: { flexDirection: 'row', gap: 10, marginTop: 16 },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: radius.pill },
  secondary: { backgroundColor: colors.surfaceRaised },
  secondaryText: { fontFamily: fonts.bold, fontSize: 16, color: colors.text },
  primary: { backgroundColor: colors.contrast },
  primaryText: { fontFamily: fonts.bold, fontSize: 16, color: colors.onContrast },
  off: { opacity: 0.4 },
  cancel: { alignItems: 'center', paddingVertical: 12 },
  cancelText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.textMuted },
}));
