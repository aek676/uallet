import { z } from "zod";

import { statusSchema } from "#/api/charge-schemas";
import { PERIODS } from "#/features/sales/utils/period";

/**
 * Search params of `/sales`. Absent is the default (today, every status), so
 * the defaults never appear in the URL; anything else unknown becomes the
 * default too, instead of an error screen.
 */
export const salesSearchSchema = z.object({
  period: z.enum(PERIODS).exclude(["today"]).optional().catch(undefined),
  status: statusSchema.optional().catch(undefined),
});
