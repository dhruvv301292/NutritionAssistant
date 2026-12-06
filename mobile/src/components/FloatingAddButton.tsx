import { useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pressable from './HapticPressable';
import { GlassFill, glassAvailable } from './Glass';
import { colors, fonts, radius } from '../theme';

// Same height and + on every tab: a circle on History and Today, a pill
// with the label on Plan.
const SIZE = 68;
const ICON = 30;
const PILL_PAD = 22;
const LABEL_GAP = 8;

// The one floating button shared by the tabs. `morph` runs 0 (round +) to
// 1 (pill with `label`) and follows the tab swipe, so the + grows into
// "+ Add recipe" as Plan slides in.
export default function FloatingAddButton({
  morph,
  label,
  accessibilityLabel,
  onPress,
}: {
  morph: Animated.AnimatedInterpolation<number> | Animated.Value;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  // The label's natural width, measured off-screen once fonts are in.
  const [labelWidth, setLabelWidth] = useState(0);
  const at = (from: number, to: number) => morph.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const pillWidth = PILL_PAD + ICON + LABEL_GAP + labelWidth + PILL_PAD;

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Animated.View
        style={[
          styles.button,
          !glassAvailable() && styles.dark,
          { width: at(SIZE, pillWidth) },
        ]}
      >
        <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={radius.pill} />
        <Feather name="plus" size={ICON} color={colors.text} />
        <Animated.View
          style={[
            styles.labelClip,
            { width: at(0, labelWidth), marginLeft: at(0, LABEL_GAP), opacity: morph.interpolate({ inputRange: [0.4, 1], outputRange: [0, 1], extrapolate: 'clamp' }) },
          ]}
        >
          <Text style={[styles.label, { width: labelWidth }]} numberOfLines={1}>
            {label}
          </Text>
        </Animated.View>
      </Animated.View>
      <View style={styles.measure} pointerEvents="none">
        <Text style={styles.label} onLayout={(e) => setLabelWidth(Math.ceil(e.nativeEvent.layout.width))}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Lifted look: a deep shadow below, and a faint light rim on the solid
  // fallback so it separates from the black background.
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: SIZE,
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.7,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  dark: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  labelClip: { overflow: 'hidden' },
  label: { fontFamily: fonts.semiBold, fontSize: 18, color: colors.text },
  measure: { position: 'absolute', opacity: 0, left: -1000, top: 0, flexDirection: 'row' },
});
