/**
 * Runs `run` now and every `intervalMs`, never twice at once: a tick that
 * finds the last run still going is skipped. `run` handles its own errors. The
 * timer doesn't keep the process alive. Returns what stops it.
 */
export function startPeriodicTask({
  run,
  intervalMs,
}: {
  run: () => Promise<void>;
  intervalMs: number;
}): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await run();
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
  };
}
