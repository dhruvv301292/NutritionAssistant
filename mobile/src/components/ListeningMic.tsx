import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Pressable from './HapticPressable';
import { Feather } from '@expo/vector-icons';
import { fonts, radius, useColors, makeStyles } from '../theme';

const SIZE = 60;

// Orange mic shown while dictating. Two soft rings grow with the speech
// volume (0–1) and settle when the user pauses. Tap to stop early.
export default function ListeningMic({ volume, onPress }: { volume: number; onPress: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const level = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(level, { toValue: volume, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [volume, level]);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 900, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [breathe]);

  const ring = (spread: number, alpha: number) => ({
    transform: [
      {
        scale: Animated.add(
          Animated.multiply(level, spread),
          breathe.interpolate({ inputRange: [0, 1], outputRange: [1.05, 1.12] })
        ),
      },
    ],
    opacity: level.interpolate({ inputRange: [0, 1], outputRange: [alpha * 0.45, alpha] }),
  });

  return (
    <View style={styles.wrap}>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Stop listening" style={styles.hit}>
        <Animated.View style={[styles.ring, ring(0.9, 0.25)]} />
        <Animated.View style={[styles.ring, ring(0.45, 0.45)]} />
        <View style={styles.mic}>
          <Feather name="mic" size={24} color={colors.onContrast} />
        </View>
      </Pressable>
      <Text style={styles.caption}>Listening…</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wrap: { alignItems: 'center', gap: 14 },
  hit: { width: SIZE * 2, height: SIZE * 2, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: SIZE, height: SIZE, borderRadius: radius.pill, backgroundColor: colors.accent },
  mic: {
    width: SIZE,
    height: SIZE,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: { fontFamily: fonts.medium, fontSize: 15, color: colors.textMuted },
}));
