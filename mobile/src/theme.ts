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

  // Legacy token names from the previous "Organic" theme, mapped onto the
  // dark palette so screens that haven't been restyled yet still render
  // legibly. Remove each once nothing references it.
  surfaceLegacy: '#1c1c1e',
  accent: '#FF9F0A',
  accent2: '#34C759',
  divider: 'rgba(255,255,255,0.12)',
  neutral100: '#1c1c1e',
  neutral200: '#2c2c2e',
  neutral300: '#3a3a3c',
  neutral400: '#5c5c62',
  neutral500: '#8e8e93',
  neutral600: '#9a9aa0',
  neutral700: '#c7c7cc',
  neutral800: '#e5e5ea',
  neutral900: '#ffffff',
  accent100: '#2c2c2e',
  accent200: '#3a3a3c',
  accent300: '#ffc6a5',
  accent400: '#f6a06b',
  accent500: '#FF9F0A',
  accent600: '#e07f00',
  accent700: '#ffffff',
  accent800: '#ffffff',
  accent900: '#ffffff',
  accent2_100: '#1c1c1e',
  accent2_500: '#34C759',
  accent2_700: '#34C759',
  accent2_800: '#ffffff',
} as const;

export const fonts = {
  regular: 'InterTight_400Regular',
  medium: 'InterTight_500Medium',
  semiBold: 'InterTight_600SemiBold',
  bold: 'InterTight_700Bold',
  extraBold: 'InterTight_800ExtraBold',
  // Legacy names kept for screens not yet restyled.
  heading: 'InterTight_800ExtraBold',
  body: 'InterTight_400Regular',
  bodySemiBold: 'InterTight_600SemiBold',
  bodyBold: 'InterTight_700Bold',
} as const;

export const radius = { sm: 8, md: 16, card: 22, lg: 28, sheet: 32, pill: 999 } as const;

export const space = { 1: 4, 2: 9, 3: 13, 4: 18, 6: 26, 8: 35 } as const;

// Big numbers: tabular figures and tight tracking (-0.03em in the design).
export function numberText(fontSize: number) {
  return { fontSize, fontVariant: ['tabular-nums' as const], letterSpacing: -0.03 * fontSize };
}

// The dark design relies on contrast rather than shadows; kept as no-ops so
// existing `...shadow.x` spreads keep compiling until those files are
// restyled.
export const shadow = { sm: {}, md: {}, lg: {} } as const;
