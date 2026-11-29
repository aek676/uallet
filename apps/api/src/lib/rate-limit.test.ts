import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createRateLimiter,
  MAX_KEYS,
  type RateLimit,
  retryAfterSeconds,
} from "#/lib/rate-limit";

const START = new Date("2026-11-28T12:00:00Z").getTime();

beforeEach(() => {
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Moves the clock to `ms` past `START`. */
function at(ms: number) {
  vi.setSystemTime(START + ms);
}

/** A limiter of 3 calls at once and one more per second. */
function setup(limit: Partial<RateLimit> = {}) {
  const limiter = createRateLimiter({ burst: 3, refillMs: 1000, ...limit });
  const takeTimes = (key: string, times: number) =>
    Array.from({ length: times }, () => limiter.take(key));
  return { limiter, takeTimes };
}

/** Fills the limiter with `MAX_KEYS - 1` other keys, one call each. */
function fillWithOthers(limiter: ReturnType<typeof createRateLimiter>) {
  for (let index = 0; index < MAX_KEYS - 1; index++) {
    limiter.take(`other-${index}`);
  }
}

const OK = { ok: true };

describe("createRateLimiter", () => {
  it("allows a burst, then refuses with the exact wait", () => {
    const { limiter, takeTimes } = setup();

    expect(takeTimes("a", 3)).toEqual([OK, OK, OK]);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 1000 });
    at(400);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 600 });
  });

  it("refills one call per refillMs", () => {
    const { limiter, takeTimes } = setup();
    takeTimes("a", 3);

    at(1000);
    expect(limiter.take("a")).toEqual(OK);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 1000 });
    at(2500);
    expect(limiter.take("a")).toEqual(OK);
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 500 });
  });

  it("doesn't extend the wait for a refused call", () => {
    const { limiter, takeTimes } = setup();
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
    const { limiter, takeTimes } = setup();
    takeTimes("a", 3);

    at(3000);
    expect(takeTimes("a", 3)).toEqual([OK, OK, OK]);
    expect(limiter.take("a")).toMatchObject({ ok: false });
  });

  describe("at MAX_KEYS", () => {
    it("forgets the idle keys first", () => {
      const { limiter } = setup({ burst: 2 });
      limiter.take("busy");
      limiter.take("busy");
      fillWithOthers(limiter);

      // At 1 s the others are full again; "busy" has one call left.
      at(1000);
      expect(limiter.take("new")).toEqual(OK);
      expect(limiter.take("busy")).toEqual(OK);
      expect(limiter.take("busy")).toMatchObject({ ok: false });
    });

    it("else forgets the key idle the longest", () => {
      const { limiter } = setup({ burst: 1 });
      limiter.take("first");
      fillWithOthers(limiter);

      expect(limiter.take("new")).toEqual(OK);
      expect(limiter.take("new")).toMatchObject({ ok: false });
      expect(limiter.take("other-0")).toMatchObject({ ok: false });
      expect(limiter.take("first")).toEqual(OK);
    });

    it("counts a key's last call, not its first, as its age", () => {
      const { limiter } = setup({ burst: 2 });
      limiter.take("first");
      fillWithOthers(limiter);
      at(100);
      limiter.take("first");

      expect(limiter.take("new")).toEqual(OK);
      expect(limiter.take("first")).toMatchObject({ ok: false });
      expect(limiter.take("other-0")).toEqual(OK);
    });
  });

  it.each<[string, Partial<RateLimit>]>([
    ["a burst of 0", { burst: 0 }],
    ["a fractional burst", { burst: 1.5 }],
    ["a refill of 0", { refillMs: 0 }],
    ["a negative refill", { refillMs: -1000 }],
    ["a fractional refill", { refillMs: 0.5 }],
  ])("refuses %s", (_, limit) => {
    expect(() =>
      createRateLimiter({ burst: 3, refillMs: 1000, ...limit }),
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
