import { useEffect, useState, useSyncExternalStore } from 'react';

// One shared ticker for all relative times (DESIGN §7.9): updates every 15 s.
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    timer = setInterval(() => {
      now = Date.now();
      for (const l of listeners) l();
    }, 15_000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useNow(): number {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => now,
  );
}

/** A per-second clock for a single countdown; mount it only where seconds matter. */
export function useSecondClock(enabled = true): number {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setT(Date.now());
    const id = setInterval(() => setT(Date.now()), 1000);
    return () => clearInterval(id);
  }, [enabled]);
  return t;
}

/** Forces a fresh value (e.g. after a mutation). */
export function bumpNow() {
  now = Date.now();
  for (const l of listeners) l();
}
