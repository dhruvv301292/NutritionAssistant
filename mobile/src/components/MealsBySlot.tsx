import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, PanResponder, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { haptics } from '../haptics';
import { Feather } from '@expo/vector-icons';
import { deleteMeal } from '../api/client';
import { fonts, radius, useColors, makeStyles } from '../theme';
import { formatTime } from '../dateUtils';
import { fmtNum } from '../macros';
import { SLOT_LABEL, SLOT_ORDER } from '../slots';
import NutritionTags from './NutritionTags';
import MoveCopySheet from './MoveCopySheet';
import MealEditSheet from './MealEditSheet';
import { slotAt, type SlotFrame } from '../mealDrag';
import { usePagerLock } from '../pagerLock';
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
  // Long press picks the card up for dragging to another slot.
  onLongPress: () => void;
  onPressOut: () => void;
  onEdit: () => void;
};

// Tap to expand: shows each ingredient with its quantity, plus Delete,
// which asks for confirmation inline before calling the API.
function MealCard({ meal, trackedMacros, onChanged, onLongPress, onPressOut, onEdit }: CardProps) {
  const colors = useColors();
  const styles = useStyles();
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
    <Pressable
      style={styles.mealCard}
      onPress={toggle}
      onLongPress={onLongPress}
      delayLongPress={300}
      onPressOut={onPressOut}
      accessibilityState={{ expanded }}
      accessibilityHint="Long press and drag to move or copy to another meal"
    >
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
                  {deleting ? <ActivityIndicator color={colors.onDanger} /> : <Text style={[styles.actionText, { color: colors.onDanger }]}>Delete</Text>}
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.actionRow}>
              <Pressable style={[styles.actionButton, styles.actionGhost]} onPress={onEdit} accessibilityRole="button">
                <Feather name="edit-2" size={15} color={colors.text} />
                <Text style={styles.actionText}>Edit</Text>
              </Pressable>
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
// snacks only appear once something has been logged as a snack — or while a
// meal is being dragged, as somewhere to drop it.
//
// Long-press a meal to pick it up and drag it onto another slot; letting go
// there opens the Move / Copy box. The page's scrolling and swipes are
// locked while dragging (onDragChange, and the pager lock).
export default function MealsBySlot({
  meals,
  trackedMacros,
  onChanged,
  onAddToSlot,
  day,
  onDragChange,
}: {
  meals: MealLog[];
  trackedMacros: TrackedMacro[];
  onChanged: () => void; // a meal was deleted, moved or copied; reload the day
  // When given, an empty slot's placeholder adds a meal to that slot.
  onAddToSlot?: (slot: Slot) => void;
  day: string; // the day shown (YYYY-MM-DD)
  onDragChange?: (dragging: boolean) => void;
}) {
  const styles = useStyles();
  const mealsBySlot = groupBySlot(meals);
  const setPagerLocked = usePagerLock();

  const [dragged, setDragged] = useState<MealLog | null>(null);
  const [over, setOver] = useState<Slot | null>(null);
  // The dropped meal, its new slot, and the day it was dropped on (kept so a
  // day change behind the box can't redirect a copy).
  const [drop, setDrop] = useState<{ meal: MealLog; to: Slot; day: string } | null>(null);
  // The meal open in the Edit box.
  const [editing, setEditing] = useState<MealLog | null>(null);
  const dragY = useRef(new Animated.Value(0)).current;
  const lift = useRef(new Animated.Value(1)).current;
  const sectionRefs = useRef<Partial<Record<Slot, View | null>>>({});
  const frames = useRef<SlotFrame[]>([]);
  // Mirrors of state for the PanResponder's callbacks.
  const draggedRef = useRef<MealLog | null>(null);
  const overRef = useRef<Slot | null>(null);
  const moving = useRef(false);
  // The PanResponder is created once; it reads the latest props from here.
  const latest = useRef({ day, onDragChange, setPagerLocked });
  latest.current = { day, onDragChange, setPagerLocked };

  const slots = SLOT_ORDER.filter((slot) => slot !== 'snack' || dragged || (mealsBySlot.snack ?? []).length > 0);

  // Measure the slot sections once the drag has rendered (with the Snacks
  // drop zone, when it's new).
  useEffect(() => {
    if (!dragged) return;
    const frame = requestAnimationFrame(() => {
      const found: SlotFrame[] = [];
      for (const slot of SLOT_ORDER) {
        sectionRefs.current[slot]?.measureInWindow((_x, y, _w, height) => {
          found.push({ slot, y, height });
        });
      }
      frames.current = found;
    });
    return () => cancelAnimationFrame(frame);
  }, [dragged]);

  function pickUp(meal: MealLog) {
    haptics.tap();
    draggedRef.current = meal;
    overRef.current = meal.slot;
    moving.current = false;
    frames.current = [];
    dragY.setValue(0);
    setDragged(meal);
    setOver(meal.slot);
    latest.current.onDragChange?.(true);
    latest.current.setPagerLocked(true);
    Animated.spring(lift, { toValue: 1.03, useNativeDriver: true, speed: 30, bounciness: 6 }).start();
  }

  // Ends a drag; `to` is the slot it was let go over (null: nowhere/cancel).
  function putDown(to: Slot | null) {
    const meal = draggedRef.current;
    if (!meal) return;
    draggedRef.current = null;
    overRef.current = null;
    moving.current = false;
    Animated.parallel([
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }),
      Animated.spring(lift, { toValue: 1, useNativeDriver: true, speed: 30, bounciness: 6 }),
    ]).start(() => setDragged(null));
    setOver(null);
    if (to && to !== meal.slot) {
      // Stay locked while the box is open: its touches still reach the
      // screen's swipe handlers through the React tree.
      setDrop({ meal, to, day: latest.current.day });
    } else {
      unlock();
    }
  }

  // The page stays locked while the Edit box is open: its touches still
  // reach the screen's swipe handlers through the React tree.
  function openEdit(meal: MealLog) {
    latest.current.onDragChange?.(true);
    latest.current.setPagerLocked(true);
    setEditing(meal);
  }

  function unlock() {
    latest.current.onDragChange?.(false);
    latest.current.setPagerLocked(false);
  }

  // A long press let go without moving: the card just settles back. (When
  // the drag takes over, the card's press also ends — but `moving` is set
  // by then, checked a frame later.)
  function pressOut() {
    requestAnimationFrame(() => {
      if (draggedRef.current && !moving.current) putDown(null);
    });
  }

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: () => !!draggedRef.current,
      onPanResponderGrant: () => {
        moving.current = true;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        dragY.setValue(g.dy);
        const slot = slotAt(g.moveY, frames.current);
        if (slot !== overRef.current) {
          overRef.current = slot;
          setOver(slot);
          if (slot) haptics.tick();
        }
      },
      onPanResponderRelease: (_, g) => putDown(slotAt(g.moveY, frames.current)),
      onPanResponderTerminate: () => putDown(null),
    })
  ).current;

  return (
    <View style={styles.list} {...pan.panHandlers}>
      {slots.map((slot) => {
        const slotMeals = mealsBySlot[slot] ?? [];
        const kcal = slotMeals.reduce((a, m) => a + sumMealNutrition(m).calories, 0);
        const holdsDragged = !!dragged && dragged.slot === slot;
        const target = !!dragged && over === slot && slot !== dragged.slot;
        return (
          <View
            key={slot}
            ref={(v) => {
              sectionRefs.current[slot] = v;
            }}
            style={holdsDragged && styles.raised}
          >
            {target && <View pointerEvents="none" style={styles.dropTarget} />}
            <View style={styles.slotHeader}>
              <Text style={styles.slotLabel}>{SLOT_LABEL[slot]}</Text>
              {slotMeals.length > 0 && <Text style={styles.slotTotal}>{fmtNum(kcal)} kcal</Text>}
            </View>
            {slotMeals.length === 0 ? (
              <Pressable
                onPress={onAddToSlot ? () => onAddToSlot(slot) : undefined}
                disabled={!onAddToSlot || !!dragged}
                accessibilityRole={onAddToSlot ? 'button' : undefined}
                accessibilityLabel={onAddToSlot ? `Nothing logged yet. Add ${slot}` : undefined}
                style={styles.empty}
              >
                <Text style={styles.emptyText}>{dragged ? 'Drop here' : 'Nothing logged yet'}</Text>
              </Pressable>
            ) : (
              <View style={{ gap: 8 }}>
                {slotMeals.map((meal) => {
                  const isDragged = dragged?.id === meal.id;
                  return (
                    <Animated.View
                      key={meal.id}
                      style={isDragged ? [styles.lifted, { transform: [{ translateY: dragY }, { scale: lift }] }] : undefined}
                    >
                      <MealCard
                        meal={meal}
                        trackedMacros={trackedMacros}
                        onChanged={onChanged}
                        onLongPress={() => pickUp(meal)}
                        onPressOut={pressOut}
                        onEdit={() => openEdit(meal)}
                      />
                    </Animated.View>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}
      <MealEditSheet
        meal={editing}
        trackedMacros={trackedMacros}
        onClose={(changed) => {
          setEditing(null);
          unlock();
          if (changed) onChanged();
        }}
      />
      <MoveCopySheet
        meal={drop?.meal ?? null}
        to={drop?.to ?? null}
        day={drop?.day ?? day}
        trackedMacros={trackedMacros}
        onClose={() => {
          setDrop(null);
          unlock();
        }}
        onDone={() => {
          setDrop(null);
          unlock();
          onChanged();
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  list: { gap: 18, paddingHorizontal: 2, marginTop: 10 },
  // The slot holding the dragged card draws above the others.
  raised: { zIndex: 10 },
  lifted: {
    zIndex: 10,
    shadowColor: '#000',
    shadowOpacity: 0.6,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 10 },
  },
  // Outline around the slot a dragged meal would land in.
  dropTarget: {
    position: 'absolute',
    top: -6,
    bottom: -6,
    left: -4,
    right: -4,
    borderRadius: radius.card + 6,
    borderWidth: 2,
    borderColor: colors.accent,
    backgroundColor: 'rgba(255,159,10,0.08)',
  },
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
}));
