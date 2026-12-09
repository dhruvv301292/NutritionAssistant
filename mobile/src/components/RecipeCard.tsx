import { useRef } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pressable from './HapticPressable';
import { sourceLabel } from '../lookupSource';
import { fonts, radius, useColors, makeStyles } from '../theme';
import { foodPer100, scale } from '../nutritionMath';
import { amountChipText, valuesChipText } from '../resultRows';
import { brandedName, ratioText, recipeBatchSize, recipePer100, type RecipeRow } from '../recipeCard';
import { batchText, canSaveRecipe, cookedWeightValue, servingValue, type RecipeCardState } from '../recipeDraft';
import type { Candidate, FoodForm, TrackedMacro } from '../types/api';
import MinusButton from './MinusButton';
import NutritionTags from './NutritionTags';

type Props = {
  card: RecipeCardState;
  trackedMacros: TrackedMacro[];
  // A save or a prompt is in flight: Save waits.
  busy: boolean;
  saving: boolean;
  saveLabel: string;
  onTitle: (title: string) => void;
  onForm: (form: FoodForm) => void;
  // The serving field's text once edited (see RecipeCardState.serving).
  onServing: (text: string) => void;
  onCooked: (text: string) => void;
  onEditQuantity: (row: RecipeRow) => void;
  onEditValues: (row: RecipeRow) => void;
  onEditRatio: (row: RecipeRow) => void;
  onRemove: (row: RecipeRow) => void;
  onPickCandidate: (row: RecipeRow, candidate: Candidate) => void;
  onSave: () => void;
};

const rowTitle = (row: RecipeRow) => (row.food ? brandedName(row.food) : row.name);

// The recipe card: title, ingredient rows (amount, cooking ratio, values,
// macros for the full amount), solid/liquid, batch size, serving size and
// per-100 values.
// Display math mirrors Go; the backend recomputes on save.
export default function RecipeCard({
  card,
  trackedMacros,
  busy,
  saving,
  saveLabel,
  onTitle,
  onForm,
  onServing,
  onCooked,
  onEditQuantity,
  onEditValues,
  onEditRatio,
  onRemove,
  onPickCandidate,
  onSave,
}: Props) {
  const colors = useColors();
  const styles = useStyles();
  const { rows, form } = card;
  // Weighed after cooking: that is the batch, and the cooking ratios are
  // hidden (they no longer count).
  const weighed = cookedWeightValue(card);
  const size = recipeBatchSize(rows, weighed);
  const per100 = recipePer100(rows, weighed);
  const cooks = rows.some((r) => r.food && r.quantity > 0 && r.cookedYield !== null);
  const unit = form === 'liquid' ? 'ml' : 'g';
  const serving = servingValue(card);
  // Unedited, the field shows the default (rounded) as rows change.
  const servingText = card.serving ?? String(Math.round(serving * 10) / 10);
  const saveEnabled = canSaveRecipe(card.title, rows, serving) && !busy && !saving;
  const titleRef = useRef<TextInput>(null);
  const perLabel = form === 'liquid' ? 'Per 100 ml' : `Per 100 g${cooks ? ' cooked' : ''}`;

  return (
    <View style={styles.card}>
      {/* The name reads as an editable field: a label, a field background
          and a pencil that focuses it. */}
      <Text style={styles.titleLabel}>Recipe name</Text>
      <Pressable onPress={() => titleRef.current?.focus()} haptic={false} accessible={false} style={styles.titleField}>
        <TextInput
          ref={titleRef}
          style={styles.title}
          value={card.title}
          onChangeText={onTitle}
          placeholder="Name your recipe"
          placeholderTextColor={colors.textFaint}
          accessibilityLabel="Recipe name"
          accessibilityHint="Edit the recipe's name"
          keyboardAppearance={colors.scheme}
          returnKeyType="done"
        />
        <Feather name="edit-2" size={16} color={colors.textMuted} />
      </Pressable>
      <View style={styles.segment}>
        {(['solid', 'liquid'] as FoodForm[]).map((f) => (
          <Pressable
            key={f}
            onPress={() => onForm(f)}
            haptic="select"
            accessibilityRole="radio"
            accessibilityState={{ selected: form === f }}
            style={[styles.segmentItem, form === f && styles.segmentItemActive]}
          >
            <Text style={[styles.segmentText, form === f && styles.segmentTextActive]}>
              {f === 'solid' ? 'Solid (g)' : 'Liquid (ml)'}
            </Text>
          </Pressable>
        ))}
      </View>

      {rows.length === 0 && <Text style={styles.empty}>No ingredients. Describe what goes in.</Text>}

      {rows.map((row) => {
        const ratio = row.food && weighed === null ? ratioText(row) : null;
        return (
          <View key={row.key} style={styles.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name} numberOfLines={2}>
                {rowTitle(row)}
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
                        <Text style={styles.chipText}>{brandedName(c.food)}</Text>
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
                    <Text style={[styles.chipText, row.quantity > 0 ? null : styles.chipTextError]}>{amountChipText(row)} ✎</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onEditValues(row)}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit nutrition values of ${row.food.name}`}
                    style={styles.chip}
                  >
                    <Text style={styles.chipText}>{valuesChipText(row.food)} ✎</Text>
                  </Pressable>
                </View>
              ) : null}
              {ratio && (
                <Pressable
                  onPress={() => onEditRatio(row)}
                  accessibilityRole="button"
                  accessibilityLabel={`Change cooking ratio of ${row.food?.name ?? row.name}`}
                >
                  <Text style={styles.ratio}>{ratio} ✎</Text>
                </Pressable>
              )}
              {row.food && row.quantity > 0 && (
                <View style={styles.macros}>
                  <NutritionTags nutrition={scale(foodPer100(row.food), row.quantity)} trackedMacros={trackedMacros} size="sm" />
                </View>
              )}
              {!row.food && !row.candidates ? (
                <Text style={styles.note}>Couldn't find this food. Remove it or describe it differently.</Text>
              ) : null}
            </View>
            <MinusButton onPress={() => onRemove(row)} accessibilityLabel={`Remove ${rowTitle(row)}`} />
          </View>
        );
      })}

      <View style={styles.footer}>
        <View style={styles.servingRow}>
          <Text style={styles.servingLabel}>{form === 'liquid' ? 'Total made' : 'Weighed after cooking'}</Text>
          <TextInput
            style={styles.servingInput}
            value={card.cooked ?? ''}
            onChangeText={onCooked}
            placeholder="—"
            placeholderTextColor={colors.textFaint}
            keyboardType="decimal-pad"
            keyboardAppearance={colors.scheme}
            selectTextOnFocus
            accessibilityLabel={`Total weight after cooking in ${unit}`}
            accessibilityHint="Optional. The whole batch weighed once cooked; makes every serving exact"
          />
          <Text style={styles.servingUnit}>{unit}</Text>
        </View>
        <Text style={styles.batch}>{batchText(size, form, cooks, weighed !== null)}</Text>
        <View style={styles.servingRow}>
          <Text style={styles.servingLabel}>1 serving =</Text>
          <TextInput
            style={[styles.servingInput, !(serving > 0) && styles.servingInputBad]}
            value={servingText}
            onChangeText={onServing}
            keyboardType="decimal-pad"
            keyboardAppearance={colors.scheme}
            selectTextOnFocus
            accessibilityLabel={`Serving size in ${form === 'liquid' ? 'ml' : 'g'}`}
            accessibilityHint="How much one serving of this recipe is"
          />
          <Text style={styles.servingUnit}>{form === 'liquid' ? 'ml' : 'g'}</Text>
        </View>
        <Text style={styles.per}>{perLabel}:</Text>
        <NutritionTags nutrition={per100} trackedMacros={trackedMacros} size="sm" />
      </View>

      <Pressable
        onPress={onSave}
        disabled={!saveEnabled}
        accessibilityRole="button"
        style={[styles.saveButton, !saveEnabled && { opacity: 0.4 }]}
      >
        {saving ? <ActivityIndicator color={colors.onContrast} /> : <Text style={styles.saveText}>{saveLabel}</Text>}
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 14, alignSelf: 'stretch' },
  titleLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.textMuted, marginBottom: 6, marginLeft: 2 },
  titleField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  title: { flex: 1, fontFamily: fonts.extraBold, fontSize: 22, letterSpacing: -0.4, color: colors.text, padding: 0 },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, padding: 3, marginBottom: 6 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: radius.pill },
  segmentItemActive: { backgroundColor: colors.contrast },
  segmentText: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.text },
  segmentTextActive: { color: colors.onContrast },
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
  ratio: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted, marginTop: 6, fontVariant: ['tabular-nums'] },
  macros: { marginTop: 7 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, paddingTop: 10, gap: 6 },
  batch: { fontFamily: fonts.bold, fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  per: { fontFamily: fonts.medium, fontSize: 13, color: colors.textMuted },
  servingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  servingLabel: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },
  servingInput: {
    minWidth: 72,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontFamily: fonts.semiBold,
    fontSize: 15,
    color: colors.text,
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
  servingInputBad: { borderColor: colors.danger },
  servingUnit: { fontFamily: fonts.medium, fontSize: 14, color: colors.textMuted },
  saveButton: {
    marginTop: 12,
    backgroundColor: colors.contrast,
    borderRadius: radius.pill,
    paddingVertical: 13,
    alignItems: 'center',
  },
  saveText: { fontFamily: fonts.bold, fontSize: 15, color: colors.onContrast },
}));
