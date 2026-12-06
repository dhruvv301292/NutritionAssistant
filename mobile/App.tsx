import { useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Animated, PanResponder, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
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
import { dragPosition, tabPill } from './src/tabPill';
import { TabBarSpaceContext } from './src/tabBarSpace';
import { PagerLockContext } from './src/pagerLock';
import { AddMealContext, type AddMealControls } from './src/addMeal';
import { AddMealButton } from './src/components/InputModeButtons';
import { useReduceMotion } from './src/useReduceMotion';
import { GlassFill } from './src/components/Glass';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { colors, fonts } from './src/theme';

const PAGES = [
  { key: 'History', icon: 'clock' as const, Screen: HistoryScreen },
  { key: 'Today', icon: 'home' as const, Screen: TodayScreen },
  { key: 'Plan', icon: 'target' as const, Screen: GoalsScreen },
];
const INITIAL_PAGE = 1; // Today

const TAB_PADDING = 5;
const TAB_GAP = 4;
// A light wash so the selected tab's glass stands out from the bar's.
const PILL_TINT = 'rgba(255,255,255,0.18)';

// The glass pill slides under the tabs, following the pager while swiping.
// It can also be dragged along the bar: it lifts, follows the finger, and
// on release settles on the nearest tab, which then opens.
function TabBar({
  progress,
  onSelect,
  onHeight,
  pagerDriven,
}: {
  progress: Animated.Value;
  onSelect: (i: number, instant?: boolean) => void;
  onHeight: (h: number) => void;
  // Off while the pill is dragged or settling, so pager events don't fight it.
  pagerDriven: { current: boolean };
}) {
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);
  const [highlighted, setHighlighted] = useState(INITIAL_PAGE);
  const highlightedRef = useRef(INITIAL_PAGE);
  useEffect(() => {
    const id = progress.addListener(({ value }) => {
      const nearest = Math.round(value);
      highlightedRef.current = nearest;
      setHighlighted((prev) => (prev === nearest ? prev : nearest));
    });
    return () => progress.removeListener(id);
  }, [progress]);

  const last = PAGES.length - 1;
  const pill = tabPill(0, barWidth, PAGES.length, TAB_PADDING, TAB_GAP);
  const step = tabPill(1, barWidth, PAGES.length, TAB_PADDING, TAB_GAP).x;
  const translateX = progress.interpolate({
    inputRange: [0, last],
    outputRange: [0, tabPill(last, barWidth, PAGES.length, TAB_PADDING, TAB_GAP).x],
    extrapolate: 'clamp',
  });

  const lift = useRef(new Animated.Value(1)).current;
  const stepRef = useRef(step);
  stepRef.current = step;
  const dragStart = useRef(0);
  const dragTab = useRef(0);
  const drag = useRef(
    PanResponder.create({
      // Taps stay with the tab buttons; a sideways move takes over as a drag.
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        pagerDriven.current = false;
        progress.stopAnimation((value) => {
          dragStart.current = value;
        });
        dragTab.current = highlightedRef.current;
        Animated.spring(lift, { toValue: 1.12, useNativeDriver: false, speed: 30, bounciness: 6 }).start();
      },
      onPanResponderMove: (_, g) => {
        const position = dragPosition(dragStart.current, g.dx, stepRef.current, PAGES.length - 1);
        progress.setValue(position);
        const nearest = Math.round(position);
        if (nearest !== dragTab.current) {
          dragTab.current = nearest;
          haptics.tick();
        }
      },
      onPanResponderRelease: () => settle(),
      onPanResponderTerminate: () => settle(),
    })
  ).current;

  function settle() {
    const target = dragTab.current;
    Animated.spring(lift, { toValue: 1, useNativeDriver: false, speed: 30, bounciness: 6 }).start();
    Animated.spring(progress, { toValue: target, useNativeDriver: false, speed: 20, bounciness: 4 }).start(() => {
      pagerDriven.current = true;
    });
    onSelect(target, true);
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.tabBarWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
    >
      <View style={styles.tabBar} onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)} {...drag.panHandlers}>
        <GlassFill fallback={colors.surface} borderRadius={999} />
        {barWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[styles.tabPill, { width: pill.width, transform: [{ translateX }, { scale: lift }] }]}
          >
            <GlassFill fallback={colors.surfaceRaised} tint={PILL_TINT} borderRadius={999} />
          </Animated.View>
        )}
        {PAGES.map((page, i) => {
          const active = i === highlighted;
          const color = active ? colors.text : colors.textMuted;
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
const PLAN_PAGE = 2;

// The floating + is big at rest and shrinks to ADD_COMPACT while Today
// scrolls down.
const ADD_BIG = 68;
const ADD_COMPACT = 52;

function MainTabs() {
  const [activeIndex, setActiveIndex] = useState(INITIAL_PAGE);
  const [tabBarSpace, setTabBarSpace] = useState(0);
  // Set while a meal card is dragged, so the pager doesn't swipe.
  const [pagerLocked, setPagerLocked] = useState(false);
  // Live pager position (page + swipe offset) for the tab bar's pill.
  const progress = useRef(new Animated.Value(INITIAL_PAGE)).current;
  const pagerRef = useRef<PagerView>(null);

  // The floating + sits above the pager, so it stays put between History
  // and Today; the focused screen says what a press does. It slides off
  // with Today as Plan (which has its own Add recipe button) comes in.
  const { width } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const addHandler = useRef<(() => void) | null>(null);
  const addGrow = useRef(new Animated.Value(1)).current; // 1 big, 0 compact
  const addBigRef = useRef(true);
  const addControls = useMemo<AddMealControls>(
    () => ({
      setHandler: (fn) => {
        addHandler.current = fn;
      },
      setBig: (big) => {
        if (addBigRef.current === big) return;
        addBigRef.current = big;
        if (reduceMotion) addGrow.setValue(big ? 1 : 0);
        else Animated.spring(addGrow, { toValue: big ? 1 : 0, friction: 9, tension: 120, useNativeDriver: true }).start();
      },
    }),
    [addGrow, reduceMotion]
  );
  // Back to full size when leaving Today.
  useEffect(() => {
    if (activeIndex !== TODAY_PAGE) addControls.setBig(true);
  }, [activeIndex, addControls]);
  const onPlan = activeIndex === PLAN_PAGE;

  // False while the tab bar's pill is being dragged or settling; it drives
  // `progress` itself then.
  const pagerDriven = useRef(true);

  function selectPage(i: number, instant?: boolean) {
    if (instant) pagerRef.current?.setPageWithoutAnimation(i);
    else pagerRef.current?.setPage(i);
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
    <PagerLockContext.Provider value={setPagerLocked}>
    <AddMealContext.Provider value={addControls}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <PagerView
          ref={pagerRef}
          style={{ flex: 1 }}
          initialPage={INITIAL_PAGE}
          onPageScroll={(e) => {
            if (pagerDriven.current) progress.setValue(e.nativeEvent.position + e.nativeEvent.offset);
          }}
          onPageSelected={(e) => {
            // A dragged pill already ticked as it crossed each tab.
            if (e.nativeEvent.position !== activeIndex && pagerDriven.current) haptics.tick();
            setActiveIndex(e.nativeEvent.position);
            setHandingOver(false);
          }}
          // On History, horizontal swipes change the day; History hands over
          // to Today itself when swiping left past today.
          scrollEnabled={(activeIndex !== HISTORY_PAGE || handingOver) && !pagerLocked}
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
        <Animated.View
          style={[
            styles.addFloating,
            {
              bottom: 16 + tabBarSpace,
              transform: [
                // `progress` is native-driver-free (the tab pill uses it), so
                // the slide and the shrink are on separate views.
                { translateX: progress.interpolate({ inputRange: [TODAY_PAGE, PLAN_PAGE], outputRange: [0, -width], extrapolate: 'clamp' }) },
              ],
            },
          ]}
          pointerEvents={onPlan ? 'none' : 'box-none'}
          accessibilityElementsHidden={onPlan}
          importantForAccessibility={onPlan ? 'no-hide-descendants' : 'auto'}
        >
          <Animated.View
            style={{
              transformOrigin: 'bottom',
              transform: [{ scale: addGrow.interpolate({ inputRange: [0, 1], outputRange: [ADD_COMPACT / ADD_BIG, 1] }) }],
            }}
          >
            <AddMealButton size={ADD_BIG} onPress={() => addHandler.current?.()} />
          </Animated.View>
        </Animated.View>
        <TabBar progress={progress} onSelect={selectPage} onHeight={setTabBarSpace} pagerDriven={pagerDriven} />
      </View>
    </AddMealContext.Provider>
    </PagerLockContext.Provider>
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
  addFloating: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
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
  },
  tabLabel: { fontFamily: fonts.semiBold, fontSize: 11 },
});
