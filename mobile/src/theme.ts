import { createContext, useContext } from 'react';
import { StyleSheet } from 'react-native';

// "Bold tiles" design (Claude Design export): black canvas, dark grey
// surfaces, and solid-colour macro tiles, plus a light version of it.
// React Native has no CSS custom properties, so each palette is a plain
// object; screens read the active one with useColors() / makeStyles().
// `contrast` is the strongest fill (primary buttons, the calories card):
// white on dark, near-black on light; `onContrast` is text on it.
export const darkColors = {
  scheme: 'dark' as 'dark' | 'light',
  bg: '#000000',
  surface: '#1c1c1e', // cards, pills, tab bar
  surfaceSunken: '#111113', // sheets, empty-slot placeholder
  surfaceRaised: '#2c2c2e', // close buttons, inactive toggles
  surfaceChat: '#262628', // assistant chat bubbles
  border: '#2c2c2e',
  text: '#ffffff',
  textMuted: '#9a9aa0',
  textFaint: '#8e8e93',
  contrast: '#ffffff',
  onContrast: '#0a0a0a',
  onContrastMuted: '#5c5c62',
  danger: '#ff453a',
  onDanger: '#ffffff',
  backdrop: 'rgba(0,0,0,0.6)',

  accent: '#FF9F0A', // listening mic, review notes
  accent2: '#34C759', // success
  divider: 'rgba(255,255,255,0.12)',
  // Tab bar and its selection pill (Apple Music style).
  barFallback: 'rgba(28,28,30,0.72)',
  pillTint: 'rgba(0,0,0,0.45)',
  pillFallback: 'rgba(0,0,0,0.5)',
};

export type Palette = typeof darkColors;

export const lightColors: Palette = {
  scheme: 'light',
  bg: '#f2f2f7',
  surface: '#ffffff',
  surfaceSunken: '#f2f2f7',
  surfaceRaised: '#e5e5ea',
  surfaceChat: '#e9e9eb',
  border: '#e5e5ea',
  text: '#000000',
  textMuted: '#6c6c70',
  textFaint: '#8e8e93',
  contrast: '#0a0a0a',
  onContrast: '#ffffff',
  onContrastMuted: '#a1a1a6',
  danger: '#ff3b30',
  onDanger: '#ffffff',
  backdrop: 'rgba(0,0,0,0.35)',

  accent: '#FF9F0A',
  accent2: '#34C759',
  divider: 'rgba(0,0,0,0.1)',
  barFallback: 'rgba(242,242,247,0.8)',
  pillTint: 'rgba(0,0,0,0.08)',
  pillFallback: 'rgba(0,0,0,0.1)',
};

export const ThemeContext = createContext<Palette>(darkColors);

export function useColors(): Palette {
  return useContext(ThemeContext);
}

// StyleSheet.create for styles that use the palette: returns a hook giving
// the styles for the active theme (built once per palette).
export function makeStyles<T extends StyleSheet.NamedStyles<T> | StyleSheet.NamedStyles<any>>(
  build: (colors: Palette) => T & StyleSheet.NamedStyles<any>
): () => T {
  const cache = new Map<Palette, T>();
  return function useStyles() {
    const c = useColors();
    let styles = cache.get(c);
    if (!styles) {
      styles = StyleSheet.create(build(c));
      cache.set(c, styles);
    }
    return styles;
  };
}

export const fonts = {
  regular: 'InterTight_400Regular',
  medium: 'InterTight_500Medium',
  semiBold: 'InterTight_600SemiBold',
  bold: 'InterTight_700Bold',
  extraBold: 'InterTight_800ExtraBold',
} as const;

export const radius = { sm: 8, md: 16, card: 22, lg: 28, sheet: 32, pill: 999 } as const;

export const space = { 1: 4, 2: 9, 3: 13, 4: 18, 6: 26, 8: 35 } as const;

// Big numbers: tabular figures and tight tracking (-0.03em in the design).
export function numberText(fontSize: number) {
  return { fontSize, fontVariant: ['tabular-nums' as const], letterSpacing: -0.03 * fontSize };
}
