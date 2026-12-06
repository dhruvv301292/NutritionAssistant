import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useColors } from '../theme';

// Arched black fade behind the floating buttons on Today: an oval centred
// on the bottom edge, darkest behind the buttons and fading out towards an
// arc that runs from the bottom corners up over them.
export default function ArcFade({ height }: { height: number }) {
  const colors = useColors();
  const id = `arc${useId().replace(/:/g, '')}`;
  return (
    <View pointerEvents="none" style={[styles.wrap, { height }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="100%" rx="50%" ry="100%" fx="50%" fy="100%">
            <Stop offset="0" stopColor={colors.bg} stopOpacity={1} />
            <Stop offset="0.55" stopColor={colors.bg} stopOpacity={0.9} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
});
