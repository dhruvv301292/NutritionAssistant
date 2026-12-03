import { useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import Pressable from './src/components/HapticPressable';
import { haptics } from './src/haptics';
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
import { tabPill } from './src/tabPill';
import { TabBarSpaceContext } from './src/tabBarSpace';
import { GlassFill } from './src/components/Glass';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { colors, fonts } from './src/theme';

const PAGES = [
  { key: 'History', icon: 'clock' as const, Screen: HistoryScreen },
  { key: 'Today', icon: 'home' as const, Screen: TodayScreen },
  { key: 'Goals', icon: 'target' as const, Screen: GoalsScreen },
];
const INITIAL_PAGE = 1; // Today

const TAB_PADDING = 5;
const TAB_GAP = 4;

// The white pill slides under the tabs, following the pager while swiping;
// a tab's icon and label turn dark once the pill is more than halfway onto it.
function TabBar({
  progress,
  onSelect,
  onHeight,
}: {
  progress: Animated.Value;
  onSelect: (i: number) => void;
  onHeight: (h: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);
  const [highlighted, setHighlighted] = useState(INITIAL_PAGE);
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      const nearest = Math.round(value);
      setHighlighted((prev) => (prev === nearest ? prev : nearest));
    });
    return () => progress.removeListener(id);
  }, [progress]);

  const last = PAGES.length - 1;
  const pill = tabPill(0, barWidth, PAGES.length, TAB_PADDING, TAB_GAP);
  const translateX = progress.interpolate({
    inputRange: [0, last],
    outputRange: [0, tabPill(last, barWidth, PAGES.length, TAB_PADDING, TAB_GAP).x],
    extrapolate: 'clamp',
  });

  return (
    <View
      pointerEvents="box-none"
      style={[styles.tabBarWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
    >
      <View style={styles.tabBar} onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}>
        <GlassFill fallback={colors.surface} borderRadius={999} />
        {barWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[styles.tabPill, { width: pill.width, transform: [{ translateX }] }]}
          />
        )}
        {PAGES.map((page, i) => {
          const active = i === highlighted;
          const color = active ? colors.ink : colors.textMuted;
          return (
            <Pressable
              key={page.key}
              onPress={() => onSelect(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={page.key}
              style={styles.tabItem}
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
  const [tabBarSpace, setTabBarSpace] = useState(0);
  // Live pager position (page + swipe offset) for the tab bar's pill.
  const progress = useRef(new Animated.Value(INITIAL_PAGE)).current;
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
    <TabBarSpaceContext.Provider value={tabBarSpace}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <PagerView
          ref={pagerRef}
          style={{ flex: 1 }}
          initialPage={INITIAL_PAGE}
          onPageScroll={(e) => progress.setValue(e.nativeEvent.position + e.nativeEvent.offset)}
          onPageSelected={(e) => {
            if (e.nativeEvent.position !== activeIndex) haptics.tick();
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
        <TabBar progress={progress} onSelect={selectPage} onHeight={setTabBarSpace} />
      </View>
    </TabBarSpaceContext.Provider>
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
  tabBarWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12 },
  tabBar: {
    flexDirection: 'row',
    borderRadius: 999,
    padding: TAB_PADDING,
    gap: TAB_GAP,
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 3, paddingTop: 9, paddingBottom: 7, borderRadius: 999 },
  tabPill: {
    position: 'absolute',
    top: TAB_PADDING,
    bottom: TAB_PADDING,
    left: TAB_PADDING,
    borderRadius: 999,
    backgroundColor: colors.white,
  },
  tabLabel: { fontFamily: fonts.semiBold, fontSize: 11 },
});
