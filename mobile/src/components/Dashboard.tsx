import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import CaloriesCard from './CaloriesCard';
import MacroTile from './MacroTile';
import MealsBySlot from './MealsBySlot';
import SummaryBars from './SummaryBars';
import Collapsible from './Collapsible';
import { CALORIES_MACRO, type CaloriesDef, type MacroDef, macroGoal, tileRows, trackedMacroDefs } from '../macros';
import type { DailySummary, Goals, Slot } from '../types/api';

// Calories card, tracked-macro tiles and the day's meals by slot — shared by
// Today and History.
export default function Dashboard({
  summary,
  goals,
  onOpenMacro,
  onChanged,
  now,
  compact,
  mealsToggle,
  showMeals = true,
  onAddToSlot,
  onDragChange,
  burned,
}: {
  summary: DailySummary;
  goals: Goals;
  onOpenMacro: (m: MacroDef | CaloriesDef) => void;
  onChanged: () => void;
  // Current time when the day shown is today; enables time-based tile glows.
  now?: Date;
  // History shows a compact bar summary instead of the big card and tiles.
  compact?: boolean;
  // Shown between the summary and the meals (History's show/hide row).
  mealsToggle?: ReactNode;
  showMeals?: boolean;
  // History: tapping an empty slot adds a meal to it.
  onAddToSlot?: (slot: Slot) => void;
  // A meal card is being dragged between slots: lock the page's scrolling.
  onDragChange?: (dragging: boolean) => void;
  // History: kcal burned that day (Health), shown in the compact summary.
  burned?: number;
}) {
  const tracked = trackedMacroDefs(goals.tracked_macros);
  return (
    <>
      {compact ? (
        <SummaryBars total={summary.total} goals={goals} tracked={tracked} onOpen={onOpenMacro} burned={burned} />
      ) : (
        <>
          <CaloriesCard
            calories={summary.total.calories}
            goal={goals.calorie_goal}
            onPress={() => onOpenMacro(CALORIES_MACRO)}
          />
          {tracked.length > 0 && (
            <View style={styles.grid}>
              {tileRows(tracked.map((m) => m.key)).map((keys) => (
                <View key={keys.join('-')} style={styles.row}>
                  {keys.map((key) => tracked.find((m) => m.key === key)!).map((m, _, row) => (
                    <MacroTile
                      key={m.key}
                      macro={m}
                      value={summary.total[m.key]}
                      goal={macroGoal(m, goals)}
                      fullWidth={row.length === 1}
                      onPress={() => onOpenMacro(m)}
                      now={now}
                    />
                  ))}
                </View>
              ))}
            </View>
          )}
        </>
      )}
      {mealsToggle}
      {compact ? (
        <Collapsible open={showMeals}>
          <MealsBySlot
            meals={summary.meals}
            trackedMacros={goals.tracked_macros}
            onChanged={onChanged}
            onAddToSlot={onAddToSlot}
            day={summary.date}
            onDragChange={onDragChange}
          />
        </Collapsible>
      ) : (
        <MealsBySlot
            meals={summary.meals}
            trackedMacros={goals.tracked_macros}
            onChanged={onChanged}
            onAddToSlot={onAddToSlot}
            day={summary.date}
            onDragChange={onDragChange}
          />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  // Same 10pt gap between columns and rows.
  grid: { gap: 10, marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10 },
});
