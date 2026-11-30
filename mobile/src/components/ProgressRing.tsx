import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

type Props = {
  size: number;
  radius: number;
  strokeWidth: number;
  pct: number; // 0..100+, clamped
  color: string;
  discColor: string; // filled circle behind the ring
  trackOpacity?: number;
  children?: ReactNode;
};

// Circular progress ring on a solid disc, with an icon (or anything) centred.
export default function ProgressRing({ size, radius, strokeWidth, pct, color, discColor, trackOpacity = 0.18, children }: Props) {
  const c = size / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = (circumference * Math.max(0, Math.min(100, pct))) / 100;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: discColor, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <Circle cx={c} cy={c} r={radius} fill="none" stroke={color} strokeOpacity={trackOpacity} strokeWidth={strokeWidth} />
        {filled > 0 && (
          <Circle
            cx={c}
            cy={c}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${filled} ${circumference}`}
            transform={`rotate(-90 ${c} ${c})`}
          />
        )}
      </Svg>
      {children}
    </View>
  );
}

// Stroke-style 24x24 icon from a raw SVG path (the design's macro icons).
export function PathIcon({ d, size, color, strokeWidth = 2.1 }: { d: string; size: number; color: string; strokeWidth?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
    </Svg>
  );
}

export const FLAME_ICON = 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z';
