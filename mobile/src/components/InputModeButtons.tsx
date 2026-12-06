import { StyleSheet, View } from 'react-native';
import Pressable from './HapticPressable';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, radius } from '../theme';
import { cameraAvailable } from '../labelPhoto';
import { GlassFill, glassAvailable } from './Glass';

export type InputMode = 'keyboard' | 'mic' | 'camera';

const ALL_MODES: InputMode[] = ['mic', 'camera', 'keyboard'];

// The round + that opens the Log a meal sheet (floating on Today and History).
export function AddMealButton({ size, onPress }: { size: number; onPress: () => void }) {
  const onGlass = glassAvailable();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Log a meal"
      style={[styles.button, !onGlass && styles.dark, { width: size, height: size, borderRadius: radius.pill }]}
    >
      <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={size / 2} />
      <Feather name="plus" size={Math.round(size * 0.44)} color={colors.text} />
    </Pressable>
  );
}

// The round mic, camera and keyboard buttons that start a message, in the
// Log a meal sheet (48pt). `modes` picks which show: while typing, mic and
// camera sit above the keyboard; while listening, camera and keyboard.
export default function InputModeButtons({
  size,
  gap = 18,
  onPick,
  disabled,
  camera = true,
  modes = ALL_MODES,
}: {
  size: number;
  gap?: number;
  onPick: (mode: InputMode) => void;
  disabled?: boolean;
  // Offer the camera (label photo) button; it's also hidden on builds
  // without the native picker.
  camera?: boolean;
  modes?: InputMode[];
}) {
  const showCamera = camera && cameraAvailable() && modes.includes('camera');
  const circle = { width: size, height: size, borderRadius: radius.pill };
  const icon = Math.round(size * 0.38);
  // Glass draws its own edge; the light rim is only for the solid fallback.
  const onGlass = glassAvailable();
  return (
    <View style={[styles.row, { gap }, disabled && { opacity: 0.4 }]}>
      {modes.includes('mic') && (
      <Pressable
        onPress={() => onPick('mic')}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Speak your meal"
        style={[styles.button, !onGlass && styles.dark, circle]}
      >
        <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={size / 2} />
        <Feather name="mic" size={icon} color={colors.text} />
      </Pressable>
      )}
      {showCamera && (
        <Pressable
          onPress={() => onPick('camera')}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel="Photograph a nutrition label"
          style={[styles.button, !onGlass && styles.dark, circle]}
        >
          <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={size / 2} />
          <Feather name="camera" size={icon} color={colors.text} />
        </Pressable>
      )}
      {modes.includes('keyboard') && (
      <Pressable
        onPress={() => onPick('keyboard')}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel="Type your meal"
        style={[styles.button, !onGlass && styles.dark, circle]}
      >
        <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={size / 2} />
        <MaterialCommunityIcons name="keyboard-outline" size={Math.round(icon * 1.15)} color={colors.text} />
      </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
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
