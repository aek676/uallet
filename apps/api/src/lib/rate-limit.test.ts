import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createRateLimiter,
  type RateLimiterOptions,
  retryAfterSeconds,
} from "#/lib/rate-limit";

/** A limiter of 3 calls at once and one more per second, on its own clock. */
function setup(options: Partial<RateLimiterOptions> = {}) {
  let time = 0;
  const limiter = createRateLimiter({
    burst: 3,
    refillMs: 1000,
    now: () => time,
    ...options,
  });
  const at = (ms: number) => {
    time = ms;
  };
  const takeTimes = (key: string, times: number) =>
    Array.from({ length: times }, () => limiter.take(key));
  return { limiter, at, takeTimes };
}

const OK = { ok: true };

afterEach(() => {
  vi.useRealTimers();
});

describe("createRateLimiter", () => {
  it("allows a burst, then refuses with the exact wait", () => {
    const { limiter, at, takeTimes } = setup();

    expect(takeTimes("a", 3)).toEqual([OK, OK, OK]);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 1000 });
    at(400);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 600 });
  });

  it("refills one call per refillMs", () => {
    const { limiter, at, takeTimes } = setup();
    takeTimes("a", 3);

    at(1000);
    expect(limiter.take("a")).toEqual(OK);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 1000 });
    at(2500);
    expect(limiter.take("a")).toEqual(OK);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 500 });
  });

  it("doesn't extend the wait for a refused call", () => {
    const { limiter, at, takeTimes } = setup();
    takeTimes("a", 3);

    for (const ms of [0, 100, 500, 999]) {
      at(ms);
      expect(limiter.take("a")).toEqual({
        ok: false,
        retryAfterMs: 1000 - ms,
      });
    }
    at(1000);
    expect(limiter.take("a")).toEqual(OK);
  });

  it("keeps each key apart", () => {
    const { limiter, takeTimes } = setup();
    takeTimes("a", 3);

    expect(limiter.take("a")).toMatchObject({ ok: false });
    expect(takeTimes("b", 3)).toEqual([OK, OK, OK]);
  });

  it("is full again after burst × refillMs idle", () => {
    const { limiter, at, takeTimes } = setup();
    takeTimes("a", 3);

    at(3000);
    expect(takeTimes("a", 3)).toEqual([OK, OK, OK]);
    expect(limiter.take("a")).toMatchObject({ ok: false });
  });

  it("uses Date.now by default", () => {
    vi.useFakeTimers({ now: new Date("2026-11-28T12:00:00Z") });
    const limiter = createRateLimiter({ burst: 1, refillMs: 1000 });

    expect(limiter.take("a")).toEqual(OK);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 1000 });
    vi.advanceTimersByTime(1000);
    expect(limiter.take("a")).toEqual(OK);
  });

  describe("at maxKeys", () => {
    it("forgets the idle keys first", () => {
      const { limiter, at } = setup({ burst: 2, maxKeys: 2 });
      limiter.take("busy");
      limiter.take("busy");
      limiter.take("idle");

      // At 1 s "idle" is full again; "busy" has one call left.
      at(1000);
      expect(limiter.take("new")).toEqual(OK);
      expect(limiter.take("busy")).toEqual(OK);
      expect(limiter.take("busy")).toMatchObject({ ok: false });
    });

    it("else forgets the key idle the longest", () => {
      const { limiter } = setup({ burst: 1, maxKeys: 2 });
      limiter.take("a");
      limiter.take("b");

      expect(limiter.take("c")).toEqual(OK);
      expect(limiter.take("b")).toMatchObject({ ok: false });
      expect(limiter.take("c")).toMatchObject({ ok: false });
      expect(limiter.take("a")).toEqual(OK);
    });

    it("counts a key's last call, not its first, as its age", () => {
      const { limiter, at } = setup({ burst: 2, maxKeys: 2 });
      limiter.take("a");
      limiter.take("b");
      at(100);
      limiter.take("a");

      expect(limiter.take("c")).toEqual(OK);
      expect(limiter.take("a")).toMatchObject({ ok: false });
    });
  });

  it.each<[string, Partial<RateLimiterOptions>]>([
    ["a burst of 0", { burst: 0 }],
    ["a fractional burst", { burst: 1.5 }],
    ["a refill of 0", { refillMs: 0 }],
    ["a negative refill", { refillMs: -1000 }],
    ["a fractional refill", { refillMs: 0.5 }],
    ["no room for keys", { maxKeys: 0 }],
  ])("refuses %s", (_, options) => {
    expect(() =>
      createRateLimiter({ burst: 3, refillMs: 1000, ...options }),
    ).toThrow(RangeError);
  });
});

describe("retryAfterSeconds", () => {
  it.each([
    [1, 1],
    [999, 1],
    [1000, 1],
    [1001, 2],
    [9_500, 10],
    [0, 1],
  ])("turns %i ms into %i s", (ms, seconds) => {
    expect(retryAfterSeconds(ms)).toBe(seconds);
  });
});
