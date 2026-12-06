import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Pressable from './HapticPressable';
import { GlassFill, glassAvailable } from './Glass';
import { fonts, radius, useColors, makeStyles } from '../theme';
import { useReduceMotion } from '../useReduceMotion';

// The round button at rest.
const SIZE = 52;
const ICON = 24;
// Collapsed while scrolling down: a small pill with the +.
const SMALL_HEIGHT = 32;
const SMALL_WIDTH = 52;
const SMALL_ICON = 18;
// The label (when shown) sits beside the +.
const PILL_PAD = 18;
const LABEL_GAP = 8;

type Value = Animated.AnimatedInterpolation<number> | Animated.Value;

// The one floating button shared by the tabs.
// `morph` runs 0 (just the +) to 1 (+ and `label`); App widens it briefly
// when the button's job changes. `collapse` runs 0 (round button) to 1
// (small + pill) and follows scrolling. `labels` are every label it may
// show, measured up front so the pill knows its width as the label changes.
export default function FloatingAddButton({
  morph,
  collapse,
  label,
  labels,
  accessibilityLabel,
  onPress,
}: {
  morph: Value;
  collapse: Value;
  label: string;
  labels: string[];
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  // Each label's natural width, measured off-screen once fonts are in.
  const [widths, setWidths] = useState<Record<string, number>>({});
  const labelWidth = widths[label] ?? 0;
  const reduceMotion = useReduceMotion();

  // A label change while it shows (e.g. leaving Plan within the 2s):
  // the old text slides up and fades as the new one rises in, and the pill
  // eases to the new width.
  const shownWidth = useRef(new Animated.Value(0)).current;
  const swap = useRef(new Animated.Value(1)).current; // 0 old label, 1 new
  const [previous, setPrevious] = useState<string | null>(null);
  const lastLabel = useRef(label);
  useEffect(() => {
    if (lastLabel.current === label) return;
    const old = lastLabel.current;
    lastLabel.current = label;
    if (reduceMotion) return;
    setPrevious(old);
    swap.setValue(0);
    Animated.timing(swap, { toValue: 1, duration: 260, useNativeDriver: false }).start(({ finished }) => {
      if (finished) setPrevious(null);
    });
  }, [label, swap, reduceMotion]);
  const widthSet = useRef(false);
  useEffect(() => {
    if (labelWidth === 0) return;
    if (!widthSet.current || reduceMotion) {
      widthSet.current = true;
      shownWidth.setValue(labelWidth);
      return;
    }
    Animated.spring(shownWidth, { toValue: labelWidth, friction: 8, tension: 90, useNativeDriver: false }).start();
  }, [labelWidth, shownWidth, reduceMotion]);

  const by = (v: Value, from: number, to: number) => v.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  // The label adds its width plus the padding a circle doesn't need.
  const labelExtra = Animated.add(shownWidth, PILL_PAD * 2 + ICON + LABEL_GAP - SIZE);
  const width = Animated.add(by(collapse, SIZE, SMALL_WIDTH), Animated.multiply(morph, labelExtra));

  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} hitSlop={8}>
      <Animated.View style={[styles.button, !glassAvailable() && styles.dark, { width, height: by(collapse, SIZE, SMALL_HEIGHT) }]}>
        <GlassFill fallback={colors.surfaceRaised} interactive borderRadius={radius.pill} />
        <Animated.View style={{ transform: [{ scale: by(collapse, 1, SMALL_ICON / ICON) }] }}>
          <Feather name="plus" size={ICON} color={colors.text} />
        </Animated.View>
        <Animated.View
          style={[
            styles.labelClip,
            {
              width: Animated.multiply(morph, shownWidth),
              marginLeft: by(morph, 0, LABEL_GAP),
              opacity: morph.interpolate({ inputRange: [0.4, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
            },
          ]}
        >
          {previous !== null && (
            <Animated.Text
              style={[
                styles.label,
                styles.swapping,
                { width: widths[previous] ?? 0, opacity: by(swap, 1, 0), transform: [{ translateY: by(swap, 0, -10) }] },
              ]}
              numberOfLines={1}
            >
              {previous}
            </Animated.Text>
          )}
          <Animated.Text
            style={[styles.label, { width: labelWidth, opacity: swap, transform: [{ translateY: by(swap, 10, 0) }] }]}
            numberOfLines={1}
          >
            {label}
          </Animated.Text>
        </Animated.View>
      </Animated.View>
      <View style={styles.measure} pointerEvents="none">
        {labels.map((l) => (
          <Text
            key={l}
            style={styles.label}
            onLayout={(e) => {
              const w = Math.ceil(e.nativeEvent.layout.width);
              setWidths((prev) => (prev[l] === w ? prev : { ...prev, [l]: w }));
            }}
          >
            {l}
          </Text>
        ))}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  // Lifted look: a deep shadow below, and a faint light rim on the solid
  // fallback so it separates from the black background.
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    shadowColor: '#000',
    shadowOpacity: 0.7,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  dark: { borderWidth: 1, borderColor: colors.divider },
  labelClip: { overflow: 'hidden', justifyContent: 'center' },
  swapping: { position: 'absolute', left: 0 },
  label: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
  measure: { position: 'absolute', opacity: 0, left: -1000, top: 0, alignItems: 'flex-start' },
}));
