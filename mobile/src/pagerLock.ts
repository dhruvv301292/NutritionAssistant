import { createContext, useContext } from 'react';

// Lets a screen stop the tab pager from swiping, e.g. while a meal card is
// being dragged between slots.
export const PagerLockContext = createContext<(locked: boolean) => void>(() => {});

export function usePagerLock(): (locked: boolean) => void {
  return useContext(PagerLockContext);
}
