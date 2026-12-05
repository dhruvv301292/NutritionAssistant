import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { LATTICE_BANDS, latticeBands } from '../lattice';

const CUBE = 13;
// White at full strength (bottom-right); kept low so it reads as a texture.
const TOP_ALPHA = 0.07;
const LEFT_ALPHA = 0.025;
const EDGE_ALPHA = 0.055;

// The sodium tile's faint cube lattice, filling its parent behind the
// content. Drawn once the tile's size is known.
export default function LatticeTexture() {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const bands = useMemo(() => latticeBands(size.w, size.h, CUBE), [size.w, size.h]);
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {bands.length > 0 && (
        <Svg width={size.w} height={size.h}>
          {bands.map((b) => {
            const k = b.level / LATTICE_BANDS;
            return (
              <G key={b.level} stroke="#ffffff" strokeOpacity={EDGE_ALPHA * k} strokeWidth={0.6}>
                <Path d={b.top} fill="#ffffff" fillOpacity={TOP_ALPHA * k} />
                <Path d={b.left} fill="#ffffff" fillOpacity={LEFT_ALPHA * k} />
              </G>
            );
          })}
        </Svg>
      )}
    </View>
  );
}
