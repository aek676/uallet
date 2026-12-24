import type { log as Logger } from "#/lib/logger";

/** A job that `src/index.ts` schedules: never throws. */
export async function deleteExpiredEmailCodes({
  deleteExpiredCodes,
  log,
}: {
  /** Deletes them and says how many. */
  deleteExpiredCodes: () => Promise<number>;
  log: Pick<typeof Logger, "info" | "error">;
}): Promise<void> {
  try {
    const deleted = await deleteExpiredCodes();
    if (deleted > 0) log.info({ deleted }, "Expired email codes deleted");
  } catch (error) {
    log.error({ err: error }, "Couldn't delete expired email codes");
  }
}
