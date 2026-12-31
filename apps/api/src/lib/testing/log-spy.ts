import { inspect } from "node:util";

import type { pino } from "pino";
import { type MockInstance, vi } from "vitest";

import { log, serializeError } from "#/lib/logger";

const LEVELS = ["info", "warn", "error"] as const;

type RequestLogSpies = Record<
  (typeof LEVELS)[number],
  ReturnType<typeof spyFn>
> & {
  /** `log.child`, called once per request with its bindings (`reqId`). */
  child: MockInstance<typeof log.child>;
};

function spyFn() {
  return vi.fn<pino.LogFn>();
}

/**
 * Spies on what handlers log. They log through a child of `log` (the
 * `requestLogging` plugin gives each request one), which has its own methods,
 * so a spy on `log` itself misses them. `vi.restoreAllMocks()` undoes it.
 */
export function spyOnRequestLogs(): RequestLogSpies {
  const levels = { info: spyFn(), warn: spyFn(), error: spyFn() };
  const createChild = log.child.bind(log);
  const child = vi
    .spyOn(log, "child")
    .mockImplementation((bindings, options) => {
      const logger = createChild(bindings, options);
      for (const level of LEVELS) {
        vi.spyOn(logger, level).mockImplementation(levels[level]);
      }
      return logger;
    });
  return { ...levels, child };
}

/**
 * Spies on every line: the handlers' and the requests' own, which
 * `spyOnRequestLogs` misses because `log` itself writes them. Here each
 * request's child is `log`. `vi.restoreAllMocks()` undoes it.
 */
export function spyOnLog() {
  vi.spyOn(log, "child").mockImplementation(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only its levels's types differ
    () => log as unknown as ReturnType<typeof log.child>,
  );
  return {
    info: vi.spyOn(log, "info").mockImplementation(() => undefined),
    warn: vi.spyOn(log, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(log, "error").mockImplementation(() => undefined),
  };
}

/** All that was logged, with the errors as `log` writes them. */
export function loggedText(
  spies: Record<(typeof LEVELS)[number], { mock: { calls: unknown[][] } }>,
): string {
  const calls = LEVELS.flatMap((level) => spies[level].mock.calls).map((args) =>
    args.map((arg) =>
      typeof arg === "object" && arg !== null && "err" in arg
        ? { ...arg, err: serializeError(arg.err) }
        : arg,
    ),
  );
  return inspect(calls, {
    depth: 20,
    maxStringLength: null,
    maxArrayLength: null,
  });
}
