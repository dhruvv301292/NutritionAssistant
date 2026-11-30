// Synchronous "already running?" guard. React state updates land on the next
// render, so a fast double tap can call a handler twice before a `saving`
// flag takes effect; this guard is checked and set in the same tick.
export function createInFlight() {
  const running = new Set<number | string>();
  return {
    start(key: number | string): boolean {
      if (running.has(key)) return false;
      running.add(key);
      return true;
    },
    finish(key: number | string): void {
      running.delete(key);
    },
  };
}
