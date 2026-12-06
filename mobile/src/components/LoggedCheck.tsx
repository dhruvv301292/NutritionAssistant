import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { haptics } from '../haptics';
import { fonts, useColors, makeStyles } from '../theme';
import { useReduceMotion } from '../useReduceMotion';

const ICON = 17;

// "Breakfast logged" with a check that pops in (a slight twist and overshoot)
// while a soft ring ripples out behind it, then the words slide in. The
// celebrate haptic is timed to the pop.
export default function LoggedCheck({ label }: { label: string }) {
  const colors = useColors();
  const styles = useStyles();
  const pop = useRef(new Animated.Value(0)).current;
  const ripple = useRef(new Animated.Value(0)).current;
  const words = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  useEffect(() => {
    haptics.celebrate();
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
      Animated.timing(ripple, { toValue: 1, duration: 550, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(words, { toValue: 1, duration: 260, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [pop, ripple, words]);

  const checkStyle = reduceMotion
    ? { opacity: pop.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }
    : {
        transform: [
          { scale: pop },
          { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ['-45deg', '0deg'] }) },
        ],
      };

  return (
    <View style={styles.row}>
      <View style={styles.iconBox}>
        {!reduceMotion && (
          <Animated.View
            style={[
              styles.ripple,
              {
                opacity: ripple.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.45, 0] }),
                transform: [{ scale: ripple.interpolate({ inputRange: [0, 1], outputRange: [0.6, 2.4] }) }],
              },
            ]}
          />
        )}
        <Animated.View style={checkStyle}>
          <Feather name="check-circle" size={ICON} color={colors.accent2} />
        </Animated.View>
      </View>
      <Animated.Text
        style={[
          styles.text,
          {
            opacity: words,
            transform: reduceMotion ? [] : [{ translateX: words.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }],
          },
        ]}
      >
        {label}
      </Animated.Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 14 },
  iconBox: { width: ICON, height: ICON, alignItems: 'center', justifyContent: 'center' },
  ripple: { position: 'absolute', width: ICON, height: ICON, borderRadius: ICON / 2, backgroundColor: colors.accent2 },
  text: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.accent2 },
}));
