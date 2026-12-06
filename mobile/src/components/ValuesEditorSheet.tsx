import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import Pressable from './HapticPressable';
import { saveFoodValues } from '../api/client';
import { foodPer100, per100ToPerServing, perServingToPer100 } from '../nutritionMath';
import type { ResultRow } from '../resultRows';
import { useColors } from '../theme';
import type { Food, FoodForm, Nutrition, TrackedMacro } from '../types/api';
import EditorSheet, { useEditorStyles } from './EditorSheet';

type Field = { key: keyof Nutrition; label: string };

const ALWAYS: Field[] = [
  { key: 'calories', label: 'Calories' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'carbs', label: 'Carbs (g)' },
  { key: 'fat', label: 'Fat (g)' },
];

const fmt = (v: number) => String(Math.round(v * 10) / 10);
const r = (v: number) => Math.round(v);

// Values editor: the label's serving size and its values per serving.
// Shows the per-100 result live; Save stores the user's own version of the
// food (see backend foods.Service.SaveValues).
export default function ValuesEditorSheet({
  row,
  trackedMacros,
  onClose,
  onSaved,
  onApply,
  subtitle = 'Copy these from the label',
}: {
  row: ResultRow | null;
  trackedMacros: TrackedMacro[];
  onClose: () => void;
  onSaved: (food: Food) => void;
  // Given: Save changes the food on the card only (a recipe's unsaved
  // ingredient) instead of saving it; onSaved is not called.
  onApply?: (food: Food) => void;
  subtitle?: string;
}) {
  const s = useEditorStyles();
  const colors = useColors();
  const fields: Field[] = [
    ...ALWAYS,
    ...(trackedMacros.includes('fiber') ? [{ key: 'fiber', label: 'Fiber (g)' } as Field] : []),
    ...(trackedMacros.includes('sodium') ? [{ key: 'sodium', label: 'Sodium (mg)' } as Field] : []),
  ];

  const [form, setForm] = useState<FoodForm>('solid');
  const [serving, setServing] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [initial, setInitial] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const food = row?.food;
    if (!food) return;
    const size = food.serving_size ?? 100;
    const perServing = per100ToPerServing(foodPer100(food), size);
    const v: Record<string, string> = {};
    for (const k of Object.keys(perServing) as (keyof Nutrition)[]) v[k] = fmt(perServing[k]);
    setForm(food.form);
    setServing(fmt(size));
    setValues(v);
    setInitial(JSON.stringify([food.form, fmt(size), v]));
    setError(null);
  }, [row]);

  const food = row?.food ?? null;
  const unit = form === 'liquid' ? 'ml' : 'g';
  const servingSize = parseFloat(serving);
  // Shown fields come from the inputs. Hidden ones (untracked fiber/sodium)
  // keep the food's per-100 value, scaled to the current serving size, so
  // changing the serving size doesn't silently change them.
  const shown = new Set(fields.map((f) => f.key));
  const hiddenPerServing = food && servingSize > 0 ? per100ToPerServing(foodPer100(food), servingSize) : null;
  const pick = (k: keyof Nutrition) =>
    shown.has(k) ? parseFloat(values[k]) || 0 : hiddenPerServing ? hiddenPerServing[k] : 0;
  const perServing: Nutrition = {
    calories: pick('calories'),
    protein: pick('protein'),
    carbs: pick('carbs'),
    fat: pick('fat'),
    fiber: pick('fiber'),
    sodium: pick('sodium'),
  };
  const per100 = perServingToPer100(perServing, servingSize);
  const changed = JSON.stringify([form, serving, values]) !== initial;
  const canSave = !!food && per100 !== null && changed && !saving;

  async function save() {
    if (!food || !row || !canSave) return;
    if (onApply) {
      onApply({ ...food, ...per100!, form, unit, serving_size: servingSize });
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = await saveFoodValues({
        ...(row.isDraft ? { draft: food } : { base_food_id: food.id }),
        form,
        serving_size: servingSize,
        per_serving: perServing,
      });
      onSaved(saved);
    } catch {
      setError('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <EditorSheet visible={!!row} title={food?.name ?? ''} subtitle={subtitle} onClose={onClose}>
      <View style={s.segment}>
        {(['solid', 'liquid'] as FoodForm[]).map((f) => (
          <Pressable
            key={f}
            onPress={() => setForm(f)}
            haptic="select"
            accessibilityRole="radio"
            accessibilityState={{ selected: form === f }}
            style={[s.segmentItem, form === f && s.segmentItemActive]}
          >
            <Text style={[s.segmentText, form === f && s.segmentTextActive]}>{f === 'solid' ? 'g' : 'ml'}</Text>
          </Pressable>
        ))}
      </View>

      <View style={s.field}>
        <Text style={s.label}>Serving size</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextInput
            style={[s.input, !(servingSize > 0) && s.inputBad]}
            value={serving}
            onChangeText={setServing}
            keyboardType="decimal-pad"
            keyboardAppearance={colors.scheme}
            selectTextOnFocus
            accessibilityLabel="Serving size"
          />
          <Text style={s.unit}>{unit}</Text>
        </View>
      </View>

      {fields.map((f) => (
        <View key={f.key} style={s.field}>
          <Text style={s.label}>{f.label}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              style={s.input}
              value={values[f.key] ?? ''}
              onChangeText={(v) => setValues((prev) => ({ ...prev, [f.key]: v }))}
              keyboardType="decimal-pad"
              keyboardAppearance={colors.scheme}
              selectTextOnFocus
              accessibilityLabel={`${f.label} per serving`}
            />
            <Text style={s.unit} />
          </View>
        </View>
      ))}

      {per100 && (
        <Text style={{ ...s.caption, color: colors.accent2 }}>
          = {r(per100.calories)} kcal · P{r(per100.protein)} C{r(per100.carbs)} F{r(per100.fat)} per 100 {unit}
        </Text>
      )}
      {error && <Text style={s.error}>{error}</Text>}

      <Pressable onPress={save} disabled={!canSave} accessibilityRole="button" style={[s.primary, !canSave && { opacity: 0.4 }]}>
        {saving ? <ActivityIndicator color={colors.onContrast} /> : <Text style={s.primaryText}>Save</Text>}
      </Pressable>
    </EditorSheet>
  );
}
