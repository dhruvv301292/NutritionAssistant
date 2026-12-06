import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import Pressable from './HapticPressable';
import EditorSheet, { useEditorStyles } from './EditorSheet';
import { parseYield } from '../cooked';
import { fonts, useColors } from '../theme';
import type { RecipeRow } from '../recipeCard';

// A recipe ingredient's cooking ratio (cooked ÷ raw weight), same bounds as
// cooked versions. Changes only the card; "Clear" removes it (the weight
// doesn't change).
export default function RecipeRatioSheet({
  row,
  onClose,
  onDone,
}: {
  row: RecipeRow | null;
  onClose: () => void;
  onDone: (cookedYield: number | null) => void;
}) {
  const s = useEditorStyles();
  const colors = useColors();
  const [text, setText] = useState('');

  useEffect(() => {
    if (!row) return;
    setText(row.cookedYield === null ? '' : String(Math.round(row.cookedYield * 100) / 100));
  }, [row]);

  const value = parseYield(text);

  return (
    <EditorSheet visible={!!row} title="Cooking ratio" subtitle={row?.food?.name ?? row?.name} onClose={onClose}>
      <View style={s.field}>
        <Text style={s.label}>Ratio</Text>
        <TextInput
          style={[s.input, value === null && text !== '' && s.inputBad]}
          value={text}
          onChangeText={setText}
          keyboardType="decimal-pad"
          keyboardAppearance={colors.scheme}
          selectTextOnFocus
          autoFocus
          accessibilityLabel="Cooking ratio"
        />
      </View>
      <Text style={s.caption}>cooked weight ÷ raw weight (0.2–5)</Text>
      <Pressable
        onPress={() => value !== null && onDone(value)}
        disabled={value === null}
        accessibilityRole="button"
        style={[s.primary, value === null && { opacity: 0.4 }]}
      >
        <Text style={s.primaryText}>Done</Text>
      </Pressable>
      {row?.cookedYield != null && (
        <Pressable
          onPress={() => onDone(null)}
          accessibilityRole="button"
          accessibilityLabel="Clear the cooking ratio"
          style={{ alignItems: 'center', paddingVertical: 10 }}
        >
          <Text style={{ fontFamily: fonts.semiBold, fontSize: 15, color: colors.textMuted }}>Clear (weight doesn't change)</Text>
        </Pressable>
      )}
    </EditorSheet>
  );
}
