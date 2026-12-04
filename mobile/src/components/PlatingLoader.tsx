import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../theme';

// Shown while a meal is being looked up: a bowl, a salad and a drumstick
// slide in around a plate, then gather onto it (the plate bumps), and the
// loop starts again. With Reduce Motion on, the plated scene just breathes.

const LOOP_MS = 2200;
const GATHER_START = 0.72;
const GATHER_END = 0.86;

type Item = { emoji: string; delay: number; from: { x: number; y: number }; rest: { x: number; y: number } };

const ITEMS: Item[] = [
  { emoji: '🥣', delay: 0.02, from: { x: -70, y: 6 }, rest: { x: -28, y: 6 } },
  { emoji: '🥗', delay: 0.12, from: { x: 70, y: 6 }, rest: { x: 28, y: 6 } },
  { emoji: '🍗', delay: 0.22, from: { x: 0, y: -46 }, rest: { x: 0, y: -16 } },
];

export default function PlatingLoader() {
  const t = useRef(new Animated.Value(0)).current;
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
            Animated.timing(t, { toValue: 1, duration: 900, useNativeDriver: true }),
            Animated.timing(t, { toValue: 0, duration: 900, useNativeDriver: true }),
          ])
        )
      : Animated.loop(Animated.timing(t, { toValue: 1, duration: LOOP_MS, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [t, reduceMotion]);

  const itemStyle = (item: Item) => {
    if (reduceMotion) {
      return { transform: [{ translateX: item.rest.x }, { translateY: item.rest.y }] };
    }
    const enterEnd = item.delay + 0.22;
    const range = [0, item.delay, enterEnd, GATHER_START, GATHER_END, 1];
    return {
      opacity: t.interpolate({ inputRange: range, outputRange: [0, 0, 1, 1, 0, 0] }),
      transform: [
        { translateX: t.interpolate({ inputRange: range, outputRange: [item.from.x, item.from.x, item.rest.x, item.rest.x, 0, 0], easing: Easing.out(Easing.back(1.4)) }) },
        { translateY: t.interpolate({ inputRange: range, outputRange: [item.from.y, item.from.y, item.rest.y, item.rest.y, 0, 0], easing: Easing.out(Easing.back(1.4)) }) },
        { scale: t.interpolate({ inputRange: range, outputRange: [0.6, 0.6, 1, 1, 0.4, 0.4] }) },
      ],
    };
  };

  const plateStyle = reduceMotion
    ? { opacity: t.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }
    : {
        transform: [
          {
            scale: t.interpolate({
              inputRange: [0, GATHER_END - 0.02, GATHER_END + 0.04, 1],
              outputRange: [1, 1, 1.14, 1],
            }),
          },
        ],
      };

  return (
    <View style={styles.wrap} accessible accessibilityRole="progressbar" accessibilityLabel="Looking up your meal">
      <View style={styles.stage}>
        <Animated.Text style={[styles.plate, plateStyle]}>🍽️</Animated.Text>
        {ITEMS.map((item) => (
          <Animated.Text key={item.emoji} style={[styles.item, itemStyle(item)]}>
            {item.emoji}
          </Animated.Text>
        ))}
      </View>
      <Text style={styles.caption}>Plating your meal…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6 },
  stage: { width: 120, height: 72, alignItems: 'center', justifyContent: 'center' },
  plate: { fontSize: 36 },
  item: { position: 'absolute', fontSize: 24 },
  caption: { fontFamily: fonts.medium, fontSize: 15, color: colors.textMuted },
});
