import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
  const qty = Number.isInteger(item.quantity) ? item.quantity : item.quantity.toFixed(1);
  return `${qty} ${item.unit} ${name}`;
}

function MealCard({ meal, trackedMacros }: { meal: MealLog; trackedMacros: TrackedMacro[] }) {
  const [expanded, setExpanded] = useState(false);
  const heading = meal.title || ingredientList(meal);

  return (
    <Pressable style={styles.mealCard} onPress={() => setExpanded((e) => !e)}>
      <View style={styles.mealHeaderRow}>
        <Text style={styles.mealName}>{heading}</Text>
        <Text style={styles.mealTime}>{formatTime(meal.logged_at)}</Text>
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
    </Pressable>
  );
}

// Breakfast, lunch and dinner always show (with a placeholder when empty);
// snacks only appear once something has been logged as a snack.
export default function MealsBySlot({ meals, trackedMacros }: { meals: MealLog[]; trackedMacros: TrackedMacro[] }) {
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
              <View style={styles.empty}>
                <Text style={styles.emptyText}>Nothing logged yet</Text>
              </View>
            ) : (
              <View style={{ gap: 8 }}>
                {slotMeals.map((meal) => (
                  <MealCard key={meal.id} meal={meal} trackedMacros={trackedMacros} />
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
});
