import { useId, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { washSpots } from '../watercolor';

// The fiber tile's watercolour wash, filling its parent behind the
// content: soft pools of green that fade out and bleed into each other.
export default function WatercolorWash() {
  const id = `wash${useId().replace(/:/g, '')}`;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const spots = useMemo(() => washSpots(size.w, size.h), [size.w, size.h]);
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {spots.length > 0 && (
        <Svg width={size.w} height={size.h}>
          <Defs>
            {spots.map((s, i) => (
              <RadialGradient key={i} id={`${id}${i}`} cx="50%" cy="50%" r="50%">
                {/* Strong centre and a firm rim before a short fade, so
                    each pool keeps a visible edge like dried pigment. */}
                <Stop offset="0" stopColor={s.color} stopOpacity={1} />
                <Stop offset="0.6" stopColor={s.color} stopOpacity={0.8} />
                <Stop offset="0.85" stopColor={s.color} stopOpacity={0.4} />
                <Stop offset="1" stopColor={s.color} stopOpacity={0} />
              </RadialGradient>
            ))}
          </Defs>
          {spots.map((s, i) => (
            <Path key={i} d={s.d} fill={`url(#${id}${i})`} />
          ))}
        </Svg>
      )}
    </View>
  );
}
