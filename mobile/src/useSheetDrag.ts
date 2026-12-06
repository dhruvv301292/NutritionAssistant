import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  PanResponder,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type PanResponderCallbacks,
} from 'react-native';

// Letting go of the sheet's list this far past its top (the bounce, which
// moves about a third as far as the finger) or flicking down from there
// closes the sheet.
const LIST_PULL_CLOSE = 28;
const LIST_FLICK = 0.5; // points per ms

// A bottom sheet in a Modal that slides itself in and out (the Modal has
// animationType="none") so the dimmed backdrop fades with it, and that
// closes by pulling down.
// - `modalVisible` drives the Modal: it stays up until the exit finishes.
// - Translate the sheet by `dragY`; fade the backdrop with `backdropOpacity`.
// - `panHandlers` go on the header (claims touches there straight away).
// - `bodyPanHandlers` go on the whole sheet: a clear downward pull on its
//   non-scrolling parts (input bar, chips) drags it.
// - `listProps` go on the sheet's ScrollView. A list shorter than the sheet
//   then can't bounce, so a pull on it drags the sheet like anywhere else.
//   A longer list, pulled down past its top and let go, closes the sheet
//   (a pull inside a scrolling native list can't be taken over by a JS
//   gesture).
// - `dismiss` slides it out, then calls onClose (close button, backdrop).
// A pull past 120pt (or a quick flick) slides the sheet out and calls
// onClose; otherwise it springs back. When `visible` turns false from
// outside, the sheet slides out before the Modal hides.
export function useSheetDrag(onClose: () => void, visible: boolean) {
  const height = Dimensions.get('window').height;
  const dragY = useRef(new Animated.Value(height)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const atTop = useRef(true);
  const closing = useRef(false);
  const [modalVisible, setModalVisible] = useState(visible);

  useEffect(() => {
    if (visible) {
      closing.current = false;
      atTop.current = true;
      setModalVisible(true);
      dragY.setValue(height);
      Animated.timing(dragY, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    } else {
      Animated.timing(dragY, { toValue: height, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(
        ({ finished }) => finished && setModalVisible(false)
      );
    }
  }, [visible, dragY, height]);

  function dismiss() {
    if (closing.current) return;
    closing.current = true;
    Keyboard.dismiss();
    Animated.timing(dragY, { toValue: height, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() =>
      closeRef.current()
    );
  }
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  // With the keyboard up, a pull down only puts the keyboard away; the
  // sheet stays (pull again to close it).
  const keyboardUp = useRef(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardWillShow', () => (keyboardUp.current = true));
    const hide = Keyboard.addListener('keyboardWillHide', () => (keyboardUp.current = false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const keyboardGesture = useRef(false);

  const drag: PanResponderCallbacks = {
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => {
      keyboardGesture.current = keyboardUp.current;
    },
    onPanResponderMove: (_, g) => {
      if (keyboardGesture.current) {
        if (g.dy > 8 && keyboardUp.current) Keyboard.dismiss();
        return;
      }
      dragY.setValue(Math.max(0, g.dy));
    },
    onPanResponderRelease: (_, g) => {
      if (keyboardGesture.current) return;
      if (g.dy > 120 || g.vy > 0.8) dismissRef.current();
      else Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
    },
    onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
  };

  const header = useRef(
    PanResponder.create({
      ...drag,
      // Claim touches that start on the handle or title right away (nothing
      // else would, and iOS then never offers the later moves); buttons in
      // the area still take their own taps first.
      onStartShouldSetPanResponder: () => true,
      // A downward pull that starts on a chip or the close button is taken
      // over once it's clearly a drag.
      onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
    })
  ).current;

  const body = useRef(
    PanResponder.create({
      ...drag,
      // Only a clearly downward pull while the list is at its top: other
      // touches stay with the list, cards and buttons.
      onMoveShouldSetPanResponderCapture: (_, g) => atTop.current && g.dy > 10 && g.dy > Math.abs(g.dx) * 1.5,
    })
  ).current;

  // Whether the list's content fits in it. Then it doesn't scroll at all, so
  // iOS never starts a native scroll and a pull anywhere on it drags the
  // sheet (via bodyPanHandlers). Tracked from sizes, not scroll events: the
  // list can jump back to the top without one (e.g. the keyboard closing).
  const [fits, setFits] = useState(true);
  const listHeight = useRef(0);
  const contentHeight = useRef(0);
  const refit = () => {
    const f = contentHeight.current <= listHeight.current + 1;
    if (f) atTop.current = true;
    setFits(f);
  };
  const onLayout = (e: LayoutChangeEvent) => {
    listHeight.current = e.nativeEvent.layout.height;
    refit();
  };
  const onContentSizeChange = (_: number, h: number) => {
    contentHeight.current = h;
    refit();
  };

  // The furthest the list was pulled past its top during this drag.
  const pulled = useRef(0);
  const onScrollBeginDrag = () => {
    pulled.current = 0;
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    atTop.current = y <= 1;
    if (y < 0) pulled.current = Math.max(pulled.current, -y);
  };
  const onScrollEndDrag = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, velocity } = e.nativeEvent;
    const pull = Math.max(pulled.current, -contentOffset.y);
    // velocity.y is negative for a downward flick.
    if (pull > LIST_PULL_CLOSE || (contentOffset.y <= 0 && (velocity?.y ?? 0) < -LIST_FLICK)) {
      if (keyboardUp.current) Keyboard.dismiss();
      else dismiss();
    }
  };

  const backdropOpacity = dragY.interpolate({ inputRange: [0, height], outputRange: [1, 0], extrapolate: 'clamp' });

  return {
    dragY,
    backdropOpacity,
    modalVisible,
    dismiss,
    panHandlers: header.panHandlers,
    bodyPanHandlers: body.panHandlers,
    listProps: {
      onScroll,
      onScrollBeginDrag,
      onScrollEndDrag,
      onLayout,
      onContentSizeChange,
      scrollEnabled: !fits,
      scrollEventThrottle: 16,
      alwaysBounceVertical: false,
    },
  };
}
