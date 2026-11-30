import { useEffect, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Animated, LayoutChangeEvent, PanResponder, Pressable, StyleSheet, Text, View, ActivityIndicator } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import PagerView from 'react-native-pager-view';
import { Feather } from '@expo/vector-icons';
import { useFonts, Caprasimo_400Regular } from '@expo-google-fonts/caprasimo';
import {
  Figtree_400Regular,
  Figtree_600SemiBold,
  Figtree_700Bold,
} from '@expo-google-fonts/figtree';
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
  const [itemWidth, setItemWidth] = useState(0);
  const lensX = useRef(new Animated.Value(0)).current;
  const lensScale = useRef(new Animated.Value(1)).current;
  const dragging = useRef(false);

  useEffect(() => {
    if (!itemWidth || dragging.current) return;
    Animated.spring(lensX, {
      toValue: activeIndex * itemWidth,
      useNativeDriver: false,
      speed: 16,
      bounciness: 8,
    }).start();
  }, [activeIndex, itemWidth]);

  const barRef = useRef<View>(null);

  function onBarLayout(e: LayoutChangeEvent) {
    setItemWidth(e.nativeEvent.layout.width / PAGES.length);
    barRef.current?.measureInWindow((x) => {
      barX.current = x;
    });
  }

  const barX = useRef(0);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        dragging.current = true;
        Animated.spring(lensScale, { toValue: 1.08, useNativeDriver: false, speed: 20, bounciness: 10 }).start();
        barRef.current?.measureInWindow((x) => {
          barX.current = x;
          moveTo(e.nativeEvent.pageX);
        });
      },
      onPanResponderMove: (e) => {
        moveTo(e.nativeEvent.pageX);
      },
      onPanResponderRelease: (e) => {
        const nearest = moveTo(e.nativeEvent.pageX);
        dragging.current = false;
        Animated.spring(lensScale, { toValue: 1, useNativeDriver: false, speed: 20, bounciness: 10 }).start();
        onSelect(nearest);
      },
    })
  ).current;

  function moveTo(pageX: number) {
    if (!itemWidth) return activeIndex;
    const maxX = itemWidth * (PAGES.length - 1);
    const localX = pageX - barX.current - itemWidth / 2;
    const next = Math.max(0, Math.min(maxX, localX));
    lensX.setValue(next);
    return Math.round(next / itemWidth);
  }

  return (
    <View style={[styles.tabBarWrap, { paddingBottom: insets.bottom || 16 }]}>
      <View ref={barRef} style={styles.tabBar} onLayout={onBarLayout}>
        <BlurView intensity={50} tint="light" style={StyleSheet.absoluteFill} />
        {itemWidth > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.lens,
              {
                width: itemWidth - 10,
                transform: [{ translateX: lensX }, { scale: lensScale }],
              },
            ]}
          >
            <BlurView intensity={80} tint="light" style={StyleSheet.absoluteFill} />
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(255,255,255,0.65)', 'rgba(255,255,255,0.12)', 'rgba(255,255,255,0.3)']}
              locations={[0, 0.55, 1]}
              style={StyleSheet.absoluteFill}
            />
            <View pointerEvents="none" style={styles.lensRimTop} />
          </Animated.View>
        )}
        {PAGES.map((page, i) => {
          const active = i === activeIndex;
          const color = active ? colors.accent700 : colors.neutral700;
          return (
            <View key={page.key} pointerEvents="none" style={styles.tabItem}>
              <Feather name={page.icon} size={22} color={color} />
              <Text style={[styles.tabLabel, { color }]}>{page.key}</Text>
            </View>
          );
        })}
        <View
          collapsable={false}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.001)' }]}
          {...panResponder.panHandlers}
        />
      </View>
    </View>
  );
}

function MainTabs() {
  const [activeIndex, setActiveIndex] = useState(INITIAL_PAGE);
  const pagerRef = useRef<PagerView>(null);

  function selectPage(i: number) {
    pagerRef.current?.setPage(i);
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={INITIAL_PAGE}
        onPageSelected={(e) => setActiveIndex(e.nativeEvent.position)}
      >
        {PAGES.map((page, i) => (
          <View key={page.key} style={{ flex: 1 }}>
            <page.Screen focused={activeIndex === i} />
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
        <ActivityIndicator color={colors.accent700} />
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
    Caprasimo_400Regular,
    Figtree_400Regular,
    Figtree_600SemiBold,
    Figtree_700Bold,
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <Root />
      </AuthProvider>
      <StatusBar style="dark" />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  tabBarWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 0,
    alignItems: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    width: '100%',
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    paddingTop: 10,
    paddingBottom: 6,
    paddingHorizontal: 5,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  lens: {
    position: 'absolute',
    top: 5,
    left: 5,
    bottom: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    overflow: 'hidden',
    shadowColor: '#fff',
    shadowOpacity: 0.6,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: -1 },
  },
  lensRimTop: {
    position: 'absolute',
    top: 1,
    left: 6,
    right: 6,
    height: 1.5,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.9)',
  },
  tabItem: { flex: 1, alignItems: 'center', gap: 2 },
  tabLabel: { fontFamily: fonts.bodySemiBold, fontSize: 10.5 },
});
