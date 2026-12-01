import { useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import PagerView from 'react-native-pager-view';
import { Feather } from '@expo/vector-icons';
import {
  useFonts,
  InterTight_400Regular,
  InterTight_500Medium,
  InterTight_600SemiBold,
  InterTight_700Bold,
  InterTight_800ExtraBold,
} from '@expo-google-fonts/inter-tight';
import TodayScreen from './src/screens/TodayScreen';
import HistoryScreen from './src/screens/HistoryScreen';
import GoalsScreen from './src/screens/GoalsScreen';
import LoginScreen from './src/screens/LoginScreen';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { colors, fonts } from './src/theme';

const PAGES = [
  { key: 'History', icon: 'clock' as const, Screen: HistoryScreen },
  { key: 'Today', icon: 'home' as const, Screen: TodayScreen },
  { key: 'Goals', icon: 'target' as const, Screen: GoalsScreen },
];
const INITIAL_PAGE = 1; // Today

function TabBar({ activeIndex, onSelect }: { activeIndex: number; onSelect: (i: number) => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.tabBarWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={styles.tabBar}>
        {PAGES.map((page, i) => {
          const active = i === activeIndex;
          const color = active ? colors.ink : colors.textMuted;
          return (
            <Pressable
              key={page.key}
              onPress={() => onSelect(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={page.key}
              style={[styles.tabItem, active && styles.tabItemActive]}
            >
              <Feather name={page.icon} size={21} color={color} />
              <Text style={[styles.tabLabel, { color }]}>{page.key}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const HISTORY_PAGE = 0;
const TODAY_PAGE = 1;

function MainTabs() {
  const [activeIndex, setActiveIndex] = useState(INITIAL_PAGE);
  const pagerRef = useRef<PagerView>(null);

  function selectPage(i: number) {
    pagerRef.current?.setPage(i);
  }

  // History locks the pager's swiping (it uses horizontal swipes to change
  // day). The pager skips its slide animation while locked, so a handover
  // to Today first unlocks it, then slides once that has taken effect.
  const [handingOver, setHandingOver] = useState(false);
  useEffect(() => {
    if (!handingOver) return;
    const frame = requestAnimationFrame(() => pagerRef.current?.setPage(TODAY_PAGE));
    return () => cancelAnimationFrame(frame);
  }, [handingOver]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={INITIAL_PAGE}
        onPageSelected={(e) => {
          setActiveIndex(e.nativeEvent.position);
          setHandingOver(false);
        }}
        // On History, horizontal swipes change the day; History hands over
        // to Today itself when swiping left past today.
        scrollEnabled={activeIndex !== HISTORY_PAGE || handingOver}
      >
        {PAGES.map((page, i) => (
          <View key={page.key} style={{ flex: 1 }}>
            {page.key === 'History' ? (
              <HistoryScreen focused={activeIndex === i} onSwipeToToday={() => setHandingOver(true)} />
            ) : (
              <page.Screen focused={activeIndex === i} />
            )}
          </View>
        ))}
      </PagerView>
      <TabBar activeIndex={activeIndex} onSelect={selectPage} />
    </View>
  );
}

function Root() {
  const { state } = useAuth();

  if (state.status === 'loading') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.text} />
      </View>
    );
  }

  if (state.status === 'signedOut') {
    return <LoginScreen />;
  }

  return <MainTabs />;
}

export default function App() {
  const [fontsLoaded] = useFonts({
    InterTight_400Regular,
    InterTight_500Medium,
    InterTight_600SemiBold,
    InterTight_700Bold,
    InterTight_800ExtraBold,
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <Root />
      </AuthProvider>
      <StatusBar style="light" />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  tabBarWrap: { paddingHorizontal: 12, paddingTop: 0, backgroundColor: colors.bg },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 999,
    padding: 5,
    gap: 4,
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 3, paddingTop: 9, paddingBottom: 7, borderRadius: 999 },
  tabItemActive: { backgroundColor: colors.white },
  tabLabel: { fontFamily: fonts.semiBold, fontSize: 11 },
});
