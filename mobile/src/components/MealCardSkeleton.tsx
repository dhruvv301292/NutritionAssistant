import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, type DimensionValue } from 'react-native';
import { colors, radius } from '../theme';

// Placeholder in the shape of a MealResultCard, shown while a meal is looked
// up. A soft light band sweeps across it; the real card then takes its place
// without the layout jumping. With Reduce Motion on, the bars only pulse.

const SWEEP_MS = 1300;
const BAND = 120;
// Graded strips fake a soft-edged gradient without a native gradient module.
const STRIPS = [0.02, 0.04, 0.06, 0.07, 0.06, 0.04, 0.02];

function Bar({ width, height, round }: { width: DimensionValue; height: number; round?: boolean }) {
  return <View style={[styles.bar, { width, height }, round && { borderRadius: radius.pill }]} />;
}

function Chips({ widths }: { widths: number[] }) {
  return (
    <View style={styles.chips}>
      {widths.map((w, i) => (
        <Bar key={i} width={w} height={24} round />
      ))}
    </View>
  );
}

export default function MealCardSkeleton() {
  const t = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setReduceMotion(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    t.setValue(0);
    const loop = reduceMotion
      ? Animated.loop(
          Animated.sequence([
            Animated.timing(t, { toValue: 1, duration: 800, useNativeDriver: true }),
            Animated.timing(t, { toValue: 0, duration: 800, useNativeDriver: true }),
          ])
        )
      : Animated.loop(
          Animated.sequence([
            Animated.timing(t, { toValue: 1, duration: SWEEP_MS, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
            Animated.delay(250),
          ])
        );
    loop.start();
    return () => loop.stop();
  }, [t, reduceMotion]);

  const pulse = reduceMotion ? { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) } : null;

  return (
    <Animated.View
      style={[styles.card, pulse]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Looking up your meal"
    >
      <View style={styles.header}>
        <Bar width={96} height={30} />
        <Bar width={30} height={30} round />
      </View>
      <View style={styles.totalChips}>
        <Chips widths={[64, 58, 52]} />
      </View>
      {[0.62, 0.48].map((w, i) => (
        <View key={i} style={styles.row}>
          <Bar width={`${w * 100}%`} height={14} />
          <Chips widths={[56, 78]} />
        </View>
      ))}

      {!reduceMotion && width > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.band,
            { transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [-BAND, width + BAND] }) }, { skewX: '-18deg' }] },
          ]}
        >
          {STRIPS.map((a, i) => (
            <View key={i} style={{ flex: 1, backgroundColor: `rgba(255,255,255,${a})` }} />
          ))}
        </Animated.View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.card, padding: 14, alignSelf: 'stretch', overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  totalChips: { marginTop: 8, marginBottom: 6 },
  row: {
    gap: 9,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.divider,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bar: { backgroundColor: colors.surfaceRaised, borderRadius: 6 },
  band: { position: 'absolute', top: -20, bottom: -20, left: 0, width: BAND, flexDirection: 'row' },
});
