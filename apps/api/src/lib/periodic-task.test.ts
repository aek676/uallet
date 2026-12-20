import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startPeriodicTask } from "#/lib/periodic-task";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("startPeriodicTask", () => {
  it("runs at start and on each interval", async () => {
    const run = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const stop = startPeriodicTask({ run, intervalMs: 1_000 });

    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(run).toHaveBeenCalledTimes(3);
    stop();
  });

  it("stops running after stop()", async () => {
    const run = vi.fn<() => Promise<void>>(() => Promise.resolve());
    const stop = startPeriodicTask({ run, intervalMs: 1_000 });
    stop();

    await vi.advanceTimersByTimeAsync(5_000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("skips a tick while a run is still going", async () => {
    const { promise, resolve: finish } = Promise.withResolvers<void>();
    const run = vi.fn<() => Promise<void>>(() => promise);
    const stop = startPeriodicTask({ run, intervalMs: 1_000 });

    await vi.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
    stop();
  });
});
