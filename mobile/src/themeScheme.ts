// Which palette to show for the user's Appearance choice. "system" follows
// the iPhone's setting (light or dark); anything unknown falls back to dark,
// the app's original look.
export type ThemePreference = 'light' | 'dark' | 'system';

export const THEME_PREFERENCES: ThemePreference[] = ['light', 'dark', 'system'];

export function parseThemePreference(stored: string | null | undefined): ThemePreference {
  return THEME_PREFERENCES.includes(stored as ThemePreference) ? (stored as ThemePreference) : 'dark';
}

export function resolveScheme(preference: ThemePreference, system: string | null | undefined): 'light' | 'dark' {
  if (preference === 'system') return system === 'light' ? 'light' : 'dark';
  return preference;
}
