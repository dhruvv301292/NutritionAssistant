import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useColors } from '../theme';

// Black scrim that fades to transparent away from a screen edge, so content
// scrolling underneath fades out instead of crowding what sits on top.
// `solid` is the share of the height (from the edge) that stays fully black.
export default function EdgeFade({
  edge,
  height,
  solid = 0,
  even = false,
}: {
  edge: 'top' | 'bottom';
  height?: number;
  solid?: number;
  // One even ramp from black to clear over the whole height, instead of
  // staying mostly dark through the first half.
  even?: boolean;
}) {
  const colors = useColors();
  const id = `fade${useId().replace(/:/g, '')}`;
  const position = edge === 'top' ? { top: 0 } : { bottom: 0 };
  // Stops run from the edge (opaque) outwards (transparent).
  const stops = even
    ? [
        { offset: 0, opacity: 1 },
        { offset: 1, opacity: 0 },
      ]
    : [
        { offset: 0, opacity: 1 },
        { offset: solid, opacity: 1 },
        { offset: solid + (1 - solid) * 0.5, opacity: 0.85 },
        { offset: 1, opacity: 0 },
      ];
  return (
    <View pointerEvents="none" style={[styles.wrap, position, height !== undefined ? { height } : styles.fill]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={edge === 'top' ? '0' : '1'} x2="0" y2={edge === 'top' ? '1' : '0'}>
            {stops.map((s, i) => (
              <Stop key={i} offset={s.offset} stopColor={colors.bg} stopOpacity={s.opacity} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0 },
  fill: { top: 0, bottom: 0 },
});
