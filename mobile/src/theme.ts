// "Bold tiles" design (Claude Design export): black canvas, dark grey
// surfaces, and solid-colour macro tiles. React Native has no CSS custom
// properties, so the palette lives here as a plain object.
export const colors = {
  bg: '#000000',
  surface: '#1c1c1e', // cards, pills, tab bar
  surfaceSunken: '#111113', // sheets, empty-slot placeholder
  surfaceRaised: '#2c2c2e', // close buttons, inactive toggles
  surfaceChat: '#262628', // assistant chat bubbles
  border: '#2c2c2e',
  text: '#ffffff',
  textMuted: '#9a9aa0',
  textFaint: '#8e8e93',
  ink: '#0a0a0a', // text on light tiles
  inkMuted: '#5c5c62',
  white: '#ffffff',
  danger: '#ff453a',
  backdrop: 'rgba(0,0,0,0.6)',

  accent: '#FF9F0A', // listening mic, review notes
  accent2: '#34C759', // success
  divider: 'rgba(255,255,255,0.12)',
} as const;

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
