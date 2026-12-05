import { useRef } from 'react';
import { Animated, Dimensions, Keyboard, PanResponder } from 'react-native';

// Pull a sheet down by its top (grab handle, title) to close it. Spread
// `panHandlers` on the header and translate the sheet by `dragY`. A pull
// past 120pt (or a quick flick) slides the sheet out and calls onClose;
// otherwise it springs back.
export function useSheetDrag(onClose: () => void) {
  const dragY = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pan = useRef(
    PanResponder.create({
      // Claim touches that start on the handle or title right away (nothing
      // else would, and iOS then never offers the later moves); buttons in
      // the area still take their own taps first.
      onStartShouldSetPanResponder: () => true,
      // A downward pull that starts on a chip or the close button is taken
      // over once it's clearly a drag.
      onMoveShouldSetPanResponderCapture: (_, g) => g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => dragY.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_, g) => {
        if (g.dy > 120 || g.vy > 0.8) {
          Keyboard.dismiss();
          Animated.timing(dragY, { toValue: Dimensions.get('window').height, duration: 200, useNativeDriver: true }).start(() => {
            closeRef.current();
            dragY.setValue(0);
          });
        } else {
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start();
        }
      },
      onPanResponderTerminate: () => Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start(),
    })
  ).current;
  return { dragY, panHandlers: pan.panHandlers };
}
