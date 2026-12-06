import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { darkColors, lightColors, ThemeContext } from './theme';
import { parseThemePreference, resolveScheme, type ThemePreference } from './themeScheme';

const KEY = 'themePreference';

type PreferenceControls = { preference: ThemePreference; setPreference: (p: ThemePreference) => void };
const PreferenceContext = createContext<PreferenceControls>({ preference: 'dark', setPreference: () => {} });

// The Appearance choice from Account (saved on the device) and the palette
// it picks. Renders nothing until the saved choice is read, so the app
// never flashes the wrong theme.
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPref] = useState<ThemePreference | null>(null);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((v) => setPref(parseThemePreference(v)))
      .catch(() => setPref('dark'));
  }, []);

  function setPreference(p: ThemePreference) {
    setPref(p);
    SecureStore.setItemAsync(KEY, p).catch(() => {});
  }

  if (preference === null) return null;
  const palette = resolveScheme(preference, system) === 'light' ? lightColors : darkColors;
  return (
    <PreferenceContext.Provider value={{ preference, setPreference }}>
      <ThemeContext.Provider value={palette}>{children}</ThemeContext.Provider>
    </PreferenceContext.Provider>
  );
}

export function useThemePreference(): PreferenceControls {
  return useContext(PreferenceContext);
}
