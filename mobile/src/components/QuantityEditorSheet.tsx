import { useEffect, useState, type ReactNode } from 'react';
import { Text, TextInput, View } from 'react-native';
import Pressable from './HapticPressable';
import { portionOf, type ResultRow } from '../resultRows';
import EditorSheet, { useEditorStyles } from './EditorSheet';
import { useColors } from '../theme';

type Mode = 'basis' | 'portion';

// Amount eaten for one row, in g/ml or in servings when the food (or
// recipe) has a serving size. Changes only this meal.
export default function QuantityEditorSheet({
  row,
  onClose,
  onDone,
  footer,
}: {
  row: ResultRow | null;
  onClose: () => void;
  onDone: (quantity: number) => void;
  // Extra controls under Done (the recipe sheet's cooking ratio link).
  footer?: ReactNode;
}) {
  const s = useEditorStyles();
  const colors = useColors();
  const portion = row?.food ? portionOf(row.food) : null;
  const serving = portion?.size;
  const [mode, setMode] = useState<Mode>('basis');
  const [text, setText] = useState('');

  useEffect(() => {
    if (!row) return;
    setMode('basis');
    setText(row.quantity > 0 ? String(Math.round(row.quantity * 10) / 10) : '');
  }, [row]);

  const value = parseFloat(text);
  const valid = value > 0;
  const quantity = mode === 'portion' && serving ? value * serving : value;
  const unit = row?.unit ?? 'g';

  function switchMode(next: Mode) {
    if (next === mode || !serving) return;
    if (valid) {
      const converted = next === 'portion' ? value / serving : value * serving;
      setText(String(Math.round(converted * 100) / 100));
    }
    setMode(next);
  }

  return (
    <EditorSheet visible={!!row} title={row?.food?.name ?? ''} subtitle="How much did you have?" onClose={onClose}>
      <View style={s.field}>
        <Text style={s.label}>Amount</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <TextInput
            style={[s.input, !valid && text !== '' && s.inputBad]}
            value={text}
            onChangeText={setText}
            keyboardType="decimal-pad"
            keyboardAppearance={colors.scheme}
            selectTextOnFocus
            autoFocus
            accessibilityLabel="Amount"
          />
          <Text style={s.unit}>{mode === 'portion' ? 'serv' : unit}</Text>
        </View>
      </View>
      {serving ? (
        <>
          <View style={s.segment}>
            {(['basis', 'portion'] as Mode[]).map((m) => (
              <Pressable key={m} onPress={() => switchMode(m)} haptic="select" style={[s.segmentItem, mode === m && s.segmentItemActive]}>
                <Text style={[s.segmentText, mode === m && s.segmentTextActive]}>{m === 'basis' ? unit : 'servings'}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.caption}>
            1 {portion?.name} = {Math.round(serving * 10) / 10} {unit}
          </Text>
        </>
      ) : null}
      <Pressable
        onPress={() => valid && onDone(quantity)}
        disabled={!valid}
        accessibilityRole="button"
        style={[s.primary, !valid && { opacity: 0.4 }]}
      >
        <Text style={s.primaryText}>Done</Text>
      </Pressable>
      {footer}
    </EditorSheet>
  );
}
