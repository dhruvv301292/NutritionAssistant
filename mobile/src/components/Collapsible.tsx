import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';

const DURATION = 260;

// Reveals its children by growing downward from zero height, and hides them
// by shrinking upward. The content is measured off-flow so it can animate
// to its real height; content changes while open resize it too.
export default function Collapsible({ open, children }: { open: boolean; children: ReactNode }) {
  const [contentHeight, setContentHeight] = useState(0);
  const height = useRef(new Animated.Value(0)).current;
  const lastOpen = useRef(open);

  useEffect(() => {
    const to = open ? contentHeight : 0;
    // Animate only when toggled; a size change while open (content loaded,
    // a meal deleted) just snaps to the new height.
    if (lastOpen.current === open) {
      height.setValue(to);
      return;
    }
    lastOpen.current = open;
    Animated.timing(height, {
      toValue: to,
      duration: DURATION,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [open, contentHeight, height]);

  return (
    <Animated.View style={[styles.clip, { height }]}>
      <View style={styles.content} onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}>
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
  // Laid out at its natural height regardless of the clip's current height.
  content: { position: 'absolute', top: 0, left: 0, right: 0 },
});
