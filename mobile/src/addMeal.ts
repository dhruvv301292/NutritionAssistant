import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

// The floating button lives above the tab pager (so it stays put while
// swiping between tabs): a + that logs a meal on History and Today, "+ Add
// recipe" on Plan. The focused screen says what a press does, and Today
// collapse it while scrolling down.
export type AddMealControls = {
  // The press handler of the focused screen; null when none is focused.
  setHandler: (fn: (() => void) | null) => void;
  // false collapses the button into a small + pill.
  setBig: (big: boolean) => void;
};

export const AddMealContext = createContext<AddMealControls>({
  setHandler: () => {},
  setBig: () => {},
});

export function useFloatingAddControls(): AddMealControls {
  return useContext(AddMealContext);
}

// While `focused`, a press of the floating button calls `onAdd` (always the
// latest one passed).
export function useFloatingAdd(focused: boolean, onAdd: () => void) {
  const { setHandler } = useContext(AddMealContext);
  const latest = useRef(onAdd);
  latest.current = onAdd;
  useEffect(() => {
    if (!focused) return;
    setHandler(() => latest.current());
    return () => setHandler(null);
  }, [focused, setHandler]);
}

// Ignore jitter smaller than this (points) when deciding the direction.
const SCROLL_SLOP = 4;
const TOP_ZONE = 24;

// A ScrollView onScroll that collapses the floating button while scrolling
// down the page and brings it back scrolling up (or near the top).
export function useCollapseOnScroll(): (e: NativeSyntheticEvent<NativeScrollEvent>) => void {
  const { setBig } = useContext(AddMealContext);
  const lastY = useRef(0);
  return useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const y = contentOffset.y;
      // At the bottom the bounce scrolls back up on its own: not the user
      // scrolling up, so leave the button as it is.
      const bottomY = contentSize.height - layoutMeasurement.height;
      if (y > TOP_ZONE && y >= bottomY - TOP_ZONE) {
        lastY.current = y;
        return;
      }
      const dy = y - lastY.current;
      if (y <= TOP_ZONE) setBig(true);
      else if (dy > SCROLL_SLOP) setBig(false);
      else if (dy < -SCROLL_SLOP) setBig(true);
      if (Math.abs(dy) > SCROLL_SLOP || y <= TOP_ZONE) lastY.current = y;
    },
    [setBig]
  );
}
