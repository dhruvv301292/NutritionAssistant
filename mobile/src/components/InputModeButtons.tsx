import { Pressable, StyleSheet, View } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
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
        style={[styles.button, styles.dark, circle, { backgroundColor: colors.surfaceRaised }]}
      >
        <MaterialCommunityIcons name="keyboard-outline" size={Math.round(icon * 1.15)} color={colors.text} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  // Lifted look: a deep shadow below, and a faint light rim on the dark
  // button so it separates from the black background.
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.7,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  dark: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
});
