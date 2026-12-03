import { createContext, useContext } from 'react';

// Height of the floating tab bar (including the home-indicator inset). The
// bar floats over the screens so their content scrolls behind its glass;
// screens pad their bottoms by this much so nothing ends up hidden under it.
export const TabBarSpaceContext = createContext(0);

export function useTabBarSpace(): number {
  return useContext(TabBarSpaceContext);
}
