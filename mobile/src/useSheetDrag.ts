import { useEffect, useRef } from 'react';
import {
  Animated,
  Dimensions,
  Keyboard,
  PanResponder,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type PanResponderCallbacks,
} from 'react-native';

// Pull a sheet down to close it, from its top (grab handle, title) or from
// anywhere in its body while its list is scrolled to the top.
// - `panHandlers` go on the header (claims touches there straight away).
// - `bodyPanHandlers` go on the whole sheet (takes over a clear downward
//   pull while the list is at its top).
// - `onScroll` goes on the sheet's ScrollView (with scrollEventThrottle).
// Translate the sheet by `dragY`. A pull past 120pt (or a quick flick)
// slides the sheet out and calls onClose; otherwise it springs back.
// `visible` is the Modal's: the sheet is put back in place as it reopens
// (not on close, or the Modal's own slide-out would replay the exit).
export function useSheetDrag(onClose: () => void, visible: boolean) {
  const dragY = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const atTop = useRef(true);

  useEffect(() => {
    if (visible) {
      dragY.setValue(0);
      atTop.current = true;
    }
  }, [visible, dragY]);

  const drag: PanResponderCallbacks = {
    onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy > 120 || g.vy > 0.8) {
        Keyboard.dismiss();
        Animated.timing(dragY, { toValue: Dimensions.get('window').height, duration: 200, useNativeDriver: true }).start(() =>
          closeRef.current()
        );
      } else {
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
      }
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

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    atTop.current = e.nativeEvent.contentOffset.y <= 0;
  };

  return { dragY, panHandlers: header.panHandlers, bodyPanHandlers: body.panHandlers, onScroll };
}
