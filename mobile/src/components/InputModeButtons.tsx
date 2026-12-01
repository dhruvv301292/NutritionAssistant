import { Pressable, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { colors, radius } from '../theme';

export type InputMode = 'keyboard' | 'mic';

// The round mic (left) and keyboard (right) buttons that start a message.
// Used floating on Today (60pt) and in the Log a meal sheet when idle (48pt).
export default function InputModeButtons({
  size,
  onPick,
  disabled,
}: {
  size: number;
  onPick: (mode: InputMode) => void;
  disabled?: boolean;
}) {
  const circle = { width: size, height: size, borderRadius: radius.pill };
  const icon = Math.round(size * 0.38);
  return (
    <View style={[styles.row, disabled && { opacity: 0.4 }]}>
      <Pressable
        onPress={() => onPick('mic')}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Speak your meal"
        style={[styles.button, circle, { backgroundColor: colors.white }]}
      >
        <Feather name="mic" size={icon} color={colors.ink} />
      </Pressable>
      <Pressable
        onPress={() => onPick('keyboard')}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Type your meal"
        style={[styles.button, circle, { backgroundColor: colors.surfaceRaised }]}
      >
        <Feather name="type" size={icon} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
});
