import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';

const DURATION = 180;

// Text that cross-fades when its content changes: the old text fades out
// on top while the new one fades in underneath.
export default function FadeText({ text, style }: { text: string; style?: StyleProp<TextStyle> }) {
  const [shown, setShown] = useState({ current: text, previous: null as string | null });
  const progress = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (text === shown.current) return;
    setShown({ current: text, previous: shown.current });
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: DURATION, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setShown((s) => ({ ...s, previous: null }));
    });
  }, [text, shown, progress]);

  return (
    <View>
      <Animated.Text style={[style, { opacity: progress }]}>{shown.current}</Animated.Text>
      {shown.previous !== null && (
        <Animated.Text
          style={[style, styles.overlay, { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}
        >
          {shown.previous}
        </Animated.Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0 },
});
