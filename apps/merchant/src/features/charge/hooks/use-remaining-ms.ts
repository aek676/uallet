import { useEffect, useState } from "react";

/** Milliseconds until `deadline`, every second; 0 once it has passed. */
export function useRemainingMs(deadline: Date): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  return Math.max(0, deadline.getTime() - now);
}
