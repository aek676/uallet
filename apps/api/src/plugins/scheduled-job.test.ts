import { Elysia } from "elysia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scheduledJob } from "#/plugins/scheduled-job";

const EVERY_SECOND = "* * * * * *";

const runMock = () => vi.fn<() => Promise<void>>(() => Promise.resolve());

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-22T10:00:00.000Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("scheduledJob", () => {
  it("runs at the pattern's times, not at start", async () => {
    const run = runMock();
    const app = new Elysia().use(
      scheduledJob({ name: "job", pattern: EVERY_SECOND, run }),
    );

    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(run).toHaveBeenCalledTimes(2);
    app.store.cron.job.stop();
  });

  it("also runs at start with runAtStart", async () => {
    const run = runMock();
    const app = new Elysia().use(
      scheduledJob({
        name: "job",
        pattern: EVERY_SECOND,
        run,
        runAtStart: true,
      }),
    );

    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(run).toHaveBeenCalledTimes(3);
    app.store.cron.job.stop();
  });

  it("skips a run while the last one is still going", async () => {
    const { promise, resolve: finish } = Promise.withResolvers<void>();
    const run = vi.fn<() => Promise<void>>(() => promise);
    const app = new Elysia().use(
      scheduledJob({
        name: "job",
        pattern: EVERY_SECOND,
        run,
        runAtStart: true,
      }),
    );

    await vi.advanceTimersByTimeAsync(3_000);
    expect(run).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(run).toHaveBeenCalledTimes(2);
    app.store.cron.job.stop();
  });

  it("keeps every job in the store, to stop them all", async () => {
    const first = runMock();
    const second = runMock();
    const app = new Elysia()
      .use(scheduledJob({ name: "first", pattern: EVERY_SECOND, run: first }))
      .use(
        scheduledJob({ name: "second", pattern: EVERY_SECOND, run: second }),
      );

    expect(Object.keys(app.store.cron)).toEqual(["first", "second"]);
    for (const job of Object.values(app.store.cron)) job.stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(first).not.toHaveBeenCalled();
    expect(second).not.toHaveBeenCalled();
  });
});
