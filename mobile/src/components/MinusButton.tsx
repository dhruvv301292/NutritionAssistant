import { StyleSheet, Text } from 'react-native';
import Pressable from './HapticPressable';
import { radius, makeStyles } from '../theme';

// Remove-from-meal button: red "−" on a dark-red disc with a red outline.
export default function MinusButton({ onPress, accessibilityLabel }: { onPress: () => void; accessibilityLabel: string }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }]}
    >
      <Text style={styles.glyph}>−</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  button: {
    width: 30,
    height: 30,
    borderRadius: radius.pill,
    backgroundColor: colors.scheme === 'light' ? '#ffe5e3' : '#3a0d0d',
    borderWidth: 1.5,
    borderColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { color: colors.danger, fontSize: 20, lineHeight: 22, fontWeight: '700', marginTop: -1 },
}));
