import { isApiError } from "@repo/api-client/errors";

import { m } from "#/paraglide/messages.js";
import { formatWait } from "#/utils/format-wait";

/** What any request can fail with. */
export function requestErrorText(error: unknown): string {
  if (!isApiError(error)) return m.wallet_request_failed();
  if (error.status === undefined) return m.wallet_request_offline();
  if (error.code !== "rate_limited") return m.wallet_request_failed();
  return error.retryAfterMs === undefined
    ? m.wallet_rate_limited()
    : m.wallet_rate_limited_for({ time: formatWait(error.retryAfterMs) });
}
