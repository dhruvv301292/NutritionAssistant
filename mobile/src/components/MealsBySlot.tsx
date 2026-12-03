import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { haptics } from '../haptics';
import { Feather } from '@expo/vector-icons';
import { deleteMeal } from '../api/client';
import { colors, fonts, radius } from '../theme';
import { formatTime } from '../dateUtils';
import { fmtNum } from '../macros';
import { SLOT_LABEL, SLOT_ORDER } from '../slots';
import NutritionTags from './NutritionTags';
import type { MealLog, Nutrition, Slot, TrackedMacro } from '../types/api';

function sumMealNutrition(meal: MealLog): Nutrition {
  const total: Nutrition = { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sodium: 0 };
  for (const item of meal.items) {
    if (!item.nutrition) continue;
    total.calories += item.nutrition.calories;
    total.protein += item.nutrition.protein;
    total.carbs += item.nutrition.carbs;
    total.fat += item.nutrition.fat;
    total.fiber += item.nutrition.fiber;
    total.sodium += item.nutrition.sodium;
  }
  return total;
}

function groupBySlot(meals: MealLog[]): Partial<Record<Slot, MealLog[]>> {
  const result: Partial<Record<Slot, MealLog[]>> = {};
  for (const meal of meals) {
    (result[meal.slot] ??= []).push(meal);
  }
  return result;
}

function ingredientList(meal: MealLog): string {
  return meal.items.map((i) => i.food?.name ?? `food #${i.food_id}`).join(', ');
}

function itemQuantityLabel(item: MealLog['items'][number]): string {
  const name = item.food?.name ?? `food #${item.food_id}`;
  const qty = Math.round(item.quantity);
  return `${qty} ${item.unit} ${name}`;
}

type CardProps = {
  meal: MealLog;
  trackedMacros: TrackedMacro[];
  onChanged: () => void;
};

// Tap to expand: shows each ingredient with its quantity, plus Delete,
// which asks for confirmation inline before calling the API.
function MealCard({ meal, trackedMacros, onChanged }: CardProps) {
  const [expanded, setExpanded] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const heading = meal.title || ingredientList(meal);

  function toggle() {
    setExpanded((e) => !e);
    setConfirmDelete(false);
    setError(null);
  }

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      await deleteMeal(meal.id);
      haptics.warning();
      onChanged();
    } catch {
      setError('Could not delete this meal.');
      setDeleting(false);
    }
  }

  return (
    <Pressable style={styles.mealCard} onPress={toggle} accessibilityState={{ expanded }}>
      <View style={styles.mealHeaderRow}>
        <Text style={styles.mealName}>{heading}</Text>
        {!meal.backdated && <Text style={styles.mealTime}>{formatTime(meal.logged_at)}</Text>}
      </View>
      {expanded && (
        <View style={styles.mealItemsList}>
          {meal.items.map((item) => (
            <Text key={item.id} style={styles.mealIngredients}>
              {itemQuantityLabel(item)}
            </Text>
          ))}
        </View>
      )}
      <View style={{ marginTop: 10 }}>
        <NutritionTags nutrition={sumMealNutrition(meal)} trackedMacros={trackedMacros} />
      </View>
      {expanded && (
        <View style={styles.actions}>
          {confirmDelete ? (
            <>
              <Text style={styles.confirmText}>Delete this meal?</Text>
              <View style={styles.actionRow}>
                <Pressable style={[styles.actionButton, styles.actionGhost]} onPress={() => setConfirmDelete(false)} disabled={deleting}>
                  <Text style={styles.actionText}>Cancel</Text>
                </Pressable>
                <Pressable style={[styles.actionButton, styles.actionDanger]} onPress={handleDelete} disabled={deleting}>
                  {deleting ? <ActivityIndicator color={colors.white} /> : <Text style={styles.actionText}>Delete</Text>}
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.actionRow}>
              <Pressable style={[styles.actionButton, styles.actionGhost]} onPress={() => setConfirmDelete(true)} accessibilityRole="button">
                <Feather name="trash-2" size={15} color={colors.danger} />
                <Text style={[styles.actionText, { color: colors.danger }]}>Delete</Text>
              </Pressable>
            </View>
          )}
          {error && <Text style={styles.errorText}>{error}</Text>}
        </View>
      )}
    </Pressable>
  );
}

// Breakfast, lunch and dinner always show (with a placeholder when empty);
// snacks only appear once something has been logged as a snack.
export default function MealsBySlot({
  meals,
  trackedMacros,
  onChanged,
  onAddToSlot,
}: {
  meals: MealLog[];
  trackedMacros: TrackedMacro[];
  onChanged: () => void; // a meal was deleted; reload the day
  // When given, an empty slot's placeholder adds a meal to that slot.
  onAddToSlot?: (slot: Slot) => void;
}) {
  const mealsBySlot = groupBySlot(meals);
  const slots = SLOT_ORDER.filter((slot) => slot !== 'snack' || (mealsBySlot.snack ?? []).length > 0);

  return (
    <View style={styles.list}>
      {slots.map((slot) => {
        const slotMeals = mealsBySlot[slot] ?? [];
        const kcal = slotMeals.reduce((a, m) => a + sumMealNutrition(m).calories, 0);
        return (
          <View key={slot}>
            <View style={styles.slotHeader}>
              <Text style={styles.slotLabel}>{SLOT_LABEL[slot]}</Text>
              {slotMeals.length > 0 && <Text style={styles.slotTotal}>{fmtNum(kcal)} kcal</Text>}
            </View>
            {slotMeals.length === 0 ? (
              <Pressable
                onPress={onAddToSlot ? () => onAddToSlot(slot) : undefined}
                disabled={!onAddToSlot}
                accessibilityRole={onAddToSlot ? 'button' : undefined}
                accessibilityLabel={onAddToSlot ? `Nothing logged yet. Add ${slot}` : undefined}
                style={styles.empty}
              >
                <Text style={styles.emptyText}>Nothing logged yet</Text>
              </Pressable>
            ) : (
              <View style={{ gap: 8 }}>
                {slotMeals.map((meal) => (
                  <MealCard key={meal.id} meal={meal} trackedMacros={trackedMacros} onChanged={onChanged} />
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 18, paddingHorizontal: 2, marginTop: 10 },
  slotHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 8, paddingBottom: 8 },
  slotLabel: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: -0.2, color: colors.text },
  slotTotal: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted, fontVariant: ['tabular-nums'] },
  empty: {
    backgroundColor: colors.surfaceSunken,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    borderRadius: radius.card,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, color: colors.textFaint },
  mealCard: { backgroundColor: colors.surface, borderRadius: radius.card, paddingVertical: 14, paddingRight: 14, paddingLeft: 16 },
  mealHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 },
  mealName: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text, flex: 1 },
  mealTime: { fontFamily: fonts.regular, fontSize: 12.5, color: colors.textMuted },
  mealItemsList: { gap: 2, marginTop: 6 },
  mealIngredients: { fontFamily: fonts.regular, fontSize: 13, color: colors.textMuted },
  actions: { marginTop: 12, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, gap: 8 },
  actionRow: { flexDirection: 'row', gap: 8 },
  actionButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: radius.pill },
  actionGhost: { backgroundColor: colors.surfaceRaised },
  actionDanger: { backgroundColor: colors.danger },
  actionText: { fontFamily: fonts.semiBold, fontSize: 14, color: colors.text },
  confirmText: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  errorText: { fontFamily: fonts.regular, fontSize: 13, color: colors.danger },
});
