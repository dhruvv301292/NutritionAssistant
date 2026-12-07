import { useEffect, useMemo, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActivityIndicator, Animated, Easing, PanResponder, StyleSheet, Text, View } from 'react-native';
import Pressable from './src/components/HapticPressable';
import { haptics } from './src/haptics';
import PagerView from 'react-native-pager-view';
import { MaterialCommunityIcons } from '@expo/vector-icons';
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
import FloatingAddButton from './src/components/FloatingAddButton';
import { useReduceMotion } from './src/useReduceMotion';
import { GlassFill } from './src/components/Glass';
import { AuthProvider, useAuth } from './src/auth/AuthContext';
import { fonts, useColors } from './src/theme';
import { ThemeProvider } from './src/ThemeProvider';

const PAGES = [
  // Solid icons, like Apple Music's tab bar.
  { key: 'History', icon: 'clock' as const, Screen: HistoryScreen },
  { key: 'Today', icon: 'home' as const, Screen: TodayScreen },
  { key: 'Plan', icon: 'bullseye-arrow' as const, Screen: GoalsScreen },
];
const INITIAL_PAGE = 1; // Today

const TAB_PADDING = 5;
const TAB_GAP = 4;
// How far the pill stretches mid-swipe (1 = a tap's full stretch), and the
// kick that starts its wobble as the swipe lands.
// The bar sits this far into the home-indicator inset, close above the
// indicator like Apple Music's, rather than a full inset above it.
const BAR_DROP = 14;
const SWIPE_STRETCH = 1;
const LAND_KICK = 9;
// How much the whole bar flexes at the pill's full stretch.
const BAR_FLEX = 0.045;
// How long the pill glides to a tapped tab.
const TAP_GLIDE_MS = 360;
// The bar is see-through glass; the selected tab's pill is a darker glass
// on it (as in Apple Music).

// The glass pill slides under the tabs, following the pager while swiping.
// It can also be dragged along the bar: it lifts, follows the finger, and
// on release settles on the nearest tab, which then opens. Tapping a tab
// springs it there itself (not following the pager, which skips its slide
// into History), stretching as it leaves and wobbling as it lands.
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
  const colors = useColors();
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
  // 0 at rest, 1 stretched wide and flattened; it overshoots below 0 on the
  // way back, which squeezes the pill the other way (the wobble).
  const squash = useRef(new Animated.Value(0)).current;
  const reduceMotion = useReduceMotion();

  // However the pill moves (swiping pages, tapping a tab, dragging it along
  // the bar), it and the bar with it stretch most halfway between two tabs
  // and wobble as it lands on one.
  const swiping = useRef(false);
  function wobble() {
    Animated.spring(squash, { toValue: 0, velocity: -LAND_KICK, friction: 2.4, tension: 150, useNativeDriver: false }).start();
  }
  useEffect(() => {
    if (reduceMotion) return;
    const id = progress.addListener(({ value }) => {
      const f = value - Math.floor(value);
      if (f > 0.01 && f < 0.99) {
        if (!swiping.current) squash.stopAnimation();
        swiping.current = true;
        squash.setValue(SWIPE_STRETCH * 4 * f * (1 - f));
      } else if (swiping.current) {
        swiping.current = false;
        wobble();
      }
    });
    return () => progress.removeListener(id);
  }, [progress, squash, reduceMotion]);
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

  function tapTab(i: number) {
    if (reduceMotion || barWidth === 0) {
      onSelect(i);
      return;
    }
    if (i === highlightedRef.current) {
      // Already here: just the landing wobble.
      wobble();
      onSelect(i);
      return;
    }
    // The pill (and the whole bar) stretch and land exactly as on a swipe:
    // the swipe listener reads this glide too.
    pagerDriven.current = false;
    progress.stopAnimation();
    Animated.timing(progress, { toValue: i, duration: TAP_GLIDE_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start(() => {
      pagerDriven.current = true;
    });
    onSelect(i);
  }

  function settle() {
    const target = dragTab.current;
    Animated.spring(lift, { toValue: 1, useNativeDriver: false, speed: 30, bounciness: 6 }).start();
    // An eased glide (no overshoot) so the landing wobbles once.
    Animated.timing(progress, { toValue: target, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => {
      pagerDriven.current = true;
    });
    onSelect(target, true);
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.tabBarWrap, { paddingBottom: Math.max(insets.bottom - BAR_DROP, 12) }]}
      onLayout={(e) => onHeight(e.nativeEvent.layout.height)}
    >
      {/* The whole bar flexes with the pill (as in Apple Music): it widens
          and flattens a little as the pill stretches, and wobbles with it. */}
      <Animated.View
        style={[
          styles.tabBar,
          {
            transform: [
              { scaleX: squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [1 - BAR_FLEX, 1, 1 + BAR_FLEX] }) },
              { scaleY: squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [1 + BAR_FLEX, 1, 1 - BAR_FLEX * 1.5] }) },
            ],
          },
        ]}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        {...drag.panHandlers}
      >
        <GlassFill fallback={colors.barFallback} clear borderRadius={999} />
        {barWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.tabPill,
              {
                width: pill.width,
                transform: [
                  { translateX },
                  { scaleX: Animated.multiply(lift, squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.8, 1, 1.38] })) },
                  { scaleY: Animated.multiply(lift, squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.18, 1, 0.76] })) },
                ],
              },
            ]}
          >
            <GlassFill fallback={colors.pillFallback} tint={colors.pillTint} borderRadius={999} />
          </Animated.View>
        )}
        {PAGES.map((page, i) => {
          const active = i === highlighted;
          const color = active ? colors.text : colors.textMuted;
          return (
            <Pressable
              key={page.key}
              onPress={() => tapTab(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={page.key}
              style={styles.tabItem}
            >
              <MaterialCommunityIcons name={page.icon} size={23} color={color} />
              <Text style={[styles.tabLabel, { color }]}>{page.key}</Text>
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
}

const HISTORY_PAGE = 0;
const TODAY_PAGE = 1;
const PLAN_PAGE = 2;

const MEAL_LABEL = 'Add a meal';
const RECIPE_LABEL = 'Add a recipe';
const LABEL_MS = 2000;


function MainTabs() {
  const colors = useColors();
  const [activeIndex, setActiveIndex] = useState(INITIAL_PAGE);
  const [tabBarSpace, setTabBarSpace] = useState(0);
  // Set while a meal card is dragged, so the pager doesn't swipe.
  const [pagerLocked, setPagerLocked] = useState(false);
  // Live pager position (page + swipe offset) for the tab bar's pill.
  const progress = useRef(new Animated.Value(INITIAL_PAGE)).current;
  const pagerRef = useRef<PagerView>(null);

  // One floating button sits above the pager, so it stays put across tabs;
  // the focused screen says what a press does. It's a round + on History
  // and Today and grows into "+ Add recipe" as Plan slides in.
  const reduceMotion = useReduceMotion();
  const addHandler = useRef<(() => void) | null>(null);
  const addCollapse = useRef(new Animated.Value(0)).current; // 0 button, 1 small + pill
  const addBigRef = useRef(true);
  const addControls = useMemo<AddMealControls>(
    () => ({
      setHandler: (fn) => {
        addHandler.current = fn;
      },
      setBig: (big) => {
        if (addBigRef.current === big) return;
        addBigRef.current = big;
        if (reduceMotion) addCollapse.setValue(big ? 0 : 1);
        else Animated.spring(addCollapse, { toValue: big ? 0 : 1, friction: 9, tension: 120, useNativeDriver: false }).start();
      },
    }),
    [addCollapse, reduceMotion]
  );
  // Back to the full button on every tab change.
  useEffect(() => {
    addControls.setBig(true);
  }, [activeIndex, addControls]);
  // Crossing into or out of Plan, the + widens to say what it does now
  // ("Add a recipe" / "Add a meal") for LABEL_MS, then shrinks back.
  // History <-> Today leaves it alone.
  const addMorph = useRef(new Animated.Value(0)).current; // 0 round +, 1 with label
  const [addLabel, setAddLabel] = useState(MEAL_LABEL);
  const prevPage = useRef(activeIndex);
  const labelTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const wasPlan = prevPage.current === PLAN_PAGE;
    const isPlan = activeIndex === PLAN_PAGE;
    prevPage.current = activeIndex;
    if (wasPlan === isPlan) return;
    const morphTo = (v: number) => {
      if (reduceMotion) addMorph.setValue(v);
      else if (v === 1) Animated.spring(addMorph, { toValue: 1, friction: 9, tension: 90, useNativeDriver: false }).start();
      else Animated.timing(addMorph, { toValue: 0, duration: 280, useNativeDriver: false }).start();
    };
    setAddLabel(isPlan ? RECIPE_LABEL : MEAL_LABEL);
    morphTo(1);
    if (labelTimer.current) clearTimeout(labelTimer.current);
    labelTimer.current = setTimeout(() => morphTo(0), LABEL_MS);
  }, [activeIndex, addMorph, reduceMotion]);
  useEffect(() => () => {
    if (labelTimer.current) clearTimeout(labelTimer.current);
  }, []);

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
        <View style={[styles.addFloating, { bottom: 16 + tabBarSpace }]} pointerEvents="box-none">
          <FloatingAddButton
            morph={addMorph}
            collapse={addCollapse}
            label={addLabel}
            labels={[MEAL_LABEL, RECIPE_LABEL]}
            accessibilityLabel={activeIndex === PLAN_PAGE ? RECIPE_LABEL : MEAL_LABEL}
            onPress={() => addHandler.current?.()}
          />
        </View>
        <TabBar progress={progress} onSelect={selectPage} onHeight={setTabBarSpace} pagerDriven={pagerDriven} />
      </View>
    </AddMealContext.Provider>
    </PagerLockContext.Provider>
    </TabBarSpaceContext.Provider>
  );
}

function Root() {
  const colors = useColors();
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

function ThemedStatusBar() {
  const colors = useColors();
  return <StatusBar style={colors.scheme === 'light' ? 'dark' : 'light'} />;
}

export default function App() {
  const colors = useColors();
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
      <ThemeProvider>
        <AuthProvider>
          <Root />
        </AuthProvider>
        <ThemedStatusBar />
      </ThemeProvider>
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
