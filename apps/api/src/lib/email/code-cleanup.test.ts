import { describe, expect, it, vi } from "vitest";

import { deleteExpiredEmailCodes } from "#/lib/email/code-cleanup";

const logMock = () => ({
  info: vi.fn<(...args: unknown[]) => void>(),
  error: vi.fn<(...args: unknown[]) => void>(),
});

describe("deleteExpiredEmailCodes", () => {
  it("logs how many it deleted", async () => {
    const log = logMock();
    await deleteExpiredEmailCodes({
      deleteExpiredCodes: () => Promise.resolve(2),
      log,
    });
    expect(log.info).toHaveBeenCalledWith(
      { deleted: 2 },
      "Expired email codes deleted",
    );
  });

  it("logs nothing when there were none", async () => {
    const log = logMock();
    await deleteExpiredEmailCodes({
      deleteExpiredCodes: () => Promise.resolve(0),
      log,
    });
    expect(log.info).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  it("logs an error and doesn't throw when the database fails", async () => {
    const failure = new Error("database down");
    const log = logMock();
    await expect(
      deleteExpiredEmailCodes({
        deleteExpiredCodes: () => Promise.reject(failure),
        log,
      }),
    ).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalledWith(
      { err: failure },
      "Couldn't delete expired email codes",
    );
  });
});
