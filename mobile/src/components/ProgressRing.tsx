import { useId, type ReactNode } from 'react';
import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle, ClipPath, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { darken, gradientSegments, pointOnRing, ringLaps } from '../ringMath';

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

// The second lap fades from the ring colour down to this share of its
// brightness at the tip, drawn in this many short arcs.
const SECOND_LAP_DARKEST = 0.5;
const SECOND_LAP_STEPS = 24;

// Circular progress ring on a solid disc, with an icon (or anything) centred.
// Past 100% the ring stays full and the rest runs on as a second lap that
// darkens from the ring colour towards its tip, which casts a soft shadow onto the ring beneath it, so going over the goal
// is visible at a glance (like Apple's Activity rings).
export default function ProgressRing({ size, radius, strokeWidth, pct, color, discColor, trackOpacity = 0.18, children }: Props) {
  const id = useId().replace(/:/g, '');
  const c = size / 2;
  const circumference = 2 * Math.PI * radius;
  const { base, overflow } = ringLaps(pct);
  // A stroke from `from` to `to` percent around the ring.
  const span = (from: number, to: number, stroke: string, cap: 'round' | 'butt') => ({
    cx: c,
    cy: c,
    r: radius,
    fill: 'none',
    stroke,
    strokeWidth,
    strokeLinecap: cap,
    strokeDasharray: `${(circumference * (to - from)) / 100} ${circumference}`,
    strokeDashoffset: -(circumference * from) / 100,
    transform: `rotate(-90 ${c} ${c})`,
  });
  const arc = (p: number, stroke = color) => ({
    cx: c,
    cy: c,
    r: radius,
    fill: 'none',
    stroke,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeDasharray: `${(circumference * p) / 100} ${circumference}`,
    transform: `rotate(-90 ${c} ${c})`,
  });

  // Shadow: a soft dark dot just ahead of the second lap's rounded end,
  // clipped to the ring so it only darkens the lap underneath.
  const shadowAhead = ((strokeWidth * 0.6) / circumference) * 100;
  const shadow = overflow !== null ? pointOnRing(c, radius, overflow + shadowAhead) : null;
  const inner = radius - strokeWidth / 2;
  const outer = radius + strokeWidth / 2;
  const ringPath =
    `M ${c - outer} ${c} a ${outer} ${outer} 0 1 0 ${outer * 2} 0 a ${outer} ${outer} 0 1 0 ${-outer * 2} 0 ` +
    `M ${c - inner} ${c} a ${inner} ${inner} 0 1 0 ${inner * 2} 0 a ${inner} ${inner} 0 1 0 ${-inner * 2} 0`;

  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: discColor, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {shadow && (
          <Defs>
            <RadialGradient id={`shade${id}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor="#000" stopOpacity={0.85} />
              <Stop offset="1" stopColor="#000" stopOpacity={0} />
            </RadialGradient>
            <ClipPath id={`ring${id}`}>
              <Path d={ringPath} clipRule="evenodd" fillRule="evenodd" />
            </ClipPath>
          </Defs>
        )}
        <Circle cx={c} cy={c} r={radius} fill="none" stroke={color} strokeOpacity={trackOpacity} strokeWidth={strokeWidth} />
        {base > 0 && <Circle {...arc(base)} />}
        {shadow && (
          <Circle cx={shadow.x} cy={shadow.y} r={strokeWidth * 1.4} fill={`url(#shade${id})`} clipPath={`url(#ring${id})`} />
        )}
        {overflow !== null &&
          gradientSegments(overflow, SECOND_LAP_STEPS, SECOND_LAP_DARKEST).map((seg, i) => (
            <Circle key={i} {...span(seg.from, seg.to, darken(color, seg.shade), 'butt')} />
          ))}
        {overflow !== null && (
          // Rounded tip in the darkest shade.
          <Circle {...span(Math.max(0, overflow - 0.01), overflow, darken(color, SECOND_LAP_DARKEST), 'round')} />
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

// Filled alert circle shown inside a limit's ring past the danger line.
export function WarningIcon({ size, color }: { size: number; color: string }) {
  return <MaterialCommunityIcons name="alert-circle" size={size} color={color} />;
}
