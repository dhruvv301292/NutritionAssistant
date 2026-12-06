import { createContext, useContext, useEffect, useRef } from 'react';

// The floating button lives above the tab pager (so it stays put while
// swiping between tabs): a + that logs a meal on History and Today, "+ Add
// recipe" on Plan. The focused screen says what a press does, and Today
// shrinks it while scrolling down.
export type AddMealControls = {
  // The press handler of the focused screen; null when none is focused.
  setHandler: (fn: (() => void) | null) => void;
  // false shrinks the button to its compact size.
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
