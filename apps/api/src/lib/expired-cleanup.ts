import type { log as Logger } from "#/lib/logger";

/** Deletes the expired rows of one table and says how many. */
type Deletion = () => Promise<number>;

/**
 * A job that `src/index.ts` schedules: never throws, and a table that fails
 * doesn't stop the others.
 */
export async function deleteExpired({
  deletions,
  log,
}: {
  /** By what the log calls them. */
  deletions: Record<string, Deletion>;
  log: Pick<typeof Logger, "info" | "error">;
}): Promise<void> {
  await Promise.all(
    Object.entries(deletions).map(async ([what, deletion]) => {
      try {
        const deleted = await deletion();
        if (deleted > 0) log.info({ deleted }, `Expired ${what} deleted`);
      } catch (error) {
        log.error({ err: error }, `Couldn't delete expired ${what}`);
      }
    }),
  );
}
