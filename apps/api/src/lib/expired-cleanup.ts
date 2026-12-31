import type { log as Logger } from "#/lib/logger";

type Deletion = () => Promise<number>;

export async function deleteExpired({
  deletions,
  log,
}: {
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
