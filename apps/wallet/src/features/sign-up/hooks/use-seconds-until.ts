import { useCallback, useSyncExternalStore } from "react";

function everySecond(listener: () => void) {
  const interval = setInterval(listener, 1000);
  return () => clearInterval(interval);
}

/** Whole seconds left until `time`, updated every second; 0 once it passed. */
export function useSecondsUntil(time: number): number {
  const read = useCallback(
    () => Math.max(0, Math.ceil((time - Date.now()) / 1000)),
    [time],
  );
  return useSyncExternalStore(everySecond, read);
}
