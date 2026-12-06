import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import Pressable from './HapticPressable';
import EditorSheet, { useEditorStyles } from './EditorSheet';
import { setCookedYield } from '../api/client';
import { parseYield } from '../cooked';
import { useColors } from '../theme';
import type { Food } from '../types/api';

// Cooked ratio of a cooked version (cooked weight ÷ raw weight). Saving
// recomputes the food from its raw label, everywhere it's logged.
export default function YieldEditorSheet({
  food,
  onClose,
  onSaved,
}: {
  food: Food | null;
  onClose: () => void;
  onSaved: (food: Food) => void;
}) {
  const s = useEditorStyles();
  const colors = useColors();
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!food) return;
    setText(String(Math.round((food.cooked_yield ?? 0) * 100) / 100));
    setSaving(false);
    setError(null);
  }, [food]);

  const value = parseYield(text);

  async function save() {
    if (!food || value === null || saving) return;
    setSaving(true);
    setError(null);
    try {
      onSaved(await setCookedYield(food.id, value));
    } catch {
      setError("Couldn't save. Try again.");
      setSaving(false);
    }
  }

  return (
    <EditorSheet visible={!!food} title="Cooked ratio" subtitle={food?.name} onClose={saving ? () => {} : onClose}>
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
          accessibilityLabel="Cooked ratio"
        />
      </View>
      <Text style={s.caption}>cooked weight ÷ raw weight</Text>
      {error && <Text style={s.error}>{error}</Text>}
      <Pressable
        onPress={save}
        disabled={value === null || saving}
        accessibilityRole="button"
        style={[s.primary, value === null && { opacity: 0.4 }]}
      >
        {saving ? <ActivityIndicator color={colors.onContrast} /> : <Text style={s.primaryText}>Save</Text>}
      </Pressable>
    </EditorSheet>
  );
}
