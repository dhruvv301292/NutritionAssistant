import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import EdgeFade from './EdgeFade';

// Height of the fade at the bottom of the header, partly over the header's
// own bottom padding plus `extra` below it.
const FADE = 20;

// A screen header that floats over its scroll content: solid black behind
// the header, fading to transparent over its last FADE points, so content
// scrolling up fades out under it. Reports its full height so the content
// can start just below it (nothing is dimmed at rest).
export default function FadingHeader({
  children,
  onHeight,
  extra = 6,
}: {
  children: ReactNode;
  onHeight: (h: number) => void;
  // Space added below the children so the fade runs past them.
  extra?: number;
}) {
  const [height, setHeight] = useState(0);
  return (
    <View
      style={styles.overlay}
      pointerEvents="box-none"
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        setHeight(h);
        onHeight(h);
      }}
    >
      <EdgeFade edge="top" solid={height > FADE ? (height - FADE) / height : 0.8} />
      {children}
      <View style={{ height: extra }} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, left: 0, right: 0 },
});
