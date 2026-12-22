import { cron } from "@elysiajs/cron";

/** Named through `cron`: `croner`, which has the job's type, isn't ours. */
type CronPlugin<Name extends string> = ReturnType<typeof cron<Name>>;

/**
 * Runs `run` at the times in `pattern`, never twice at once: a run that's due
 * while the last one is still going is skipped. `run` handles its own errors.
 * The timer doesn't keep the process alive.
 *
 * It starts on `.use()`, so only `src/index.ts` uses it: tests import `app.ts`.
 * `store.cron` holds every job, to stop them on shutdown.
 */
export function scheduledJob<const Name extends string>({
  name,
  pattern,
  run,
  runAtStart = false,
}: {
  name: Name;
  /** Cron syntax, with optional seconds first. */
  pattern: string;
  run: () => Promise<void>;
  /** Also run now, without waiting for the first time in `pattern`. */
  runAtStart?: boolean;
}): CronPlugin<Name> {
  const schedule = cron({ name, pattern, run, protect: true, unref: true });
  return (app) => {
    const scheduled = schedule(app);
    if (runAtStart) void scheduled.store.cron[name].trigger();
    return scheduled;
  };
}
