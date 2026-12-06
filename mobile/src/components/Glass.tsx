import { useColors } from '../theme';
import { StyleSheet, View, type ColorValue, type StyleProp, type ViewStyle } from 'react-native';

// Apple's Liquid Glass (iOS 26+) through expo-glass-effect. The native module
// is required lazily: a build without it, or an older iOS, gets a plain view
// with the fallback colour instead.
type GlassModule = typeof import('expo-glass-effect');
let glass: GlassModule | null | undefined;

function glassModule(): GlassModule | null {
  if (glass === undefined) {
    try {
      const mod: GlassModule = require('expo-glass-effect');
      glass = mod.isLiquidGlassAvailable() && mod.isGlassEffectAPIAvailable() ? mod : null;
    } catch {
      glass = null;
    }
  }
  return glass;
}

export function glassAvailable(): boolean {
  return glassModule() !== null;
}

// Fills its parent (absolutely positioned) with glass, or the fallback colour.
// Put it first inside a rounded container so the content draws on top.
export function GlassFill({
  fallback,
  tint,
  interactive,
  borderRadius,
  clear,
}: {
  fallback: ColorValue;
  tint?: ColorValue;
  interactive?: boolean;
  borderRadius: number;
  // Apple's more see-through glass (the content behind shows more).
  clear?: boolean;
}) {
  const colors = useColors();
  const mod = glassModule();
  const shape: StyleProp<ViewStyle> = [StyleSheet.absoluteFill, { borderRadius }];
  if (!mod) return <View pointerEvents="none" style={[shape, { backgroundColor: fallback }]} />;
  const { GlassView } = mod;
  return (
    <GlassView
      pointerEvents="none"
      style={[shape, { overflow: 'hidden' }]}
      glassEffectStyle={clear ? 'clear' : 'regular'}
      colorScheme={colors.scheme}
      tintColor={tint}
      isInteractive={interactive}
    />
  );
}
