import { describe, expect, it, vi } from "vitest";

import { deleteExpired } from "#/lib/expired-cleanup";

const logMock = () => ({
  info: vi.fn<(...args: unknown[]) => void>(),
  error: vi.fn<(...args: unknown[]) => void>(),
});

describe("deleteExpired", () => {
  it("logs how many it deleted of each", async () => {
    const log = logMock();
    await deleteExpired({
      deletions: {
        "email codes": () => Promise.resolve(2),
        sessions: () => Promise.resolve(1),
      },
      log,
    });
    expect(log.info.mock.calls).toEqual([
      [{ deleted: 2 }, "Expired email codes deleted"],
      [{ deleted: 1 }, "Expired sessions deleted"],
    ]);
  });

  it("logs nothing when there were none", async () => {
    const log = logMock();
    await deleteExpired({
      deletions: { challenges: () => Promise.resolve(0) },
      log,
    });
    expect(log.info).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it("logs an error and goes on with the others when one fails", async () => {
    const failure = new Error("database down");
    const sessions = vi.fn<() => Promise<number>>(() => Promise.resolve(3));
    const log = logMock();
    await expect(
      deleteExpired({
        deletions: {
          "email codes": () => Promise.reject(failure),
          sessions,
        },
        log,
      }),
    ).resolves.toBeUndefined();
    expect(sessions).toHaveBeenCalledOnce();
    expect(log.error.mock.calls).toEqual([
      [{ err: failure }, "Couldn't delete expired email codes"],
    ]);
    expect(log.info.mock.calls).toEqual([
      [{ deleted: 3 }, "Expired sessions deleted"],
    ]);
  });
});
