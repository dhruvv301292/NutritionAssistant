import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { useReduceMotion } from '../useReduceMotion';

// Wraps a card so it rises and fades in when it mounts, and sinks and fades
// out when `leaving` turns true (then calls onLeft so the owner can remove
// it). With Reduce Motion on, it only fades.
export default function CardTransition({
  leaving = false,
  onLeft,
  children,
}: {
  leaving?: boolean;
  onLeft?: () => void;
  children: ReactNode;
}) {
  const v = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();
  const onLeftRef = useRef(onLeft);
  onLeftRef.current = onLeft;

  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v]);

  useEffect(() => {
    if (!leaving) return;
    Animated.timing(v, { toValue: 0, duration: 200, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(
      ({ finished }) => finished && onLeftRef.current?.()
    );
  }, [leaving, v]);

  const style = reduceMotion
    ? { opacity: v }
    : {
        opacity: v,
        transform: [
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
          { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
        ],
      };

  return (
    <Animated.View style={style} pointerEvents={leaving ? 'none' : 'auto'}>
      {children}
    </Animated.View>
  );
}
