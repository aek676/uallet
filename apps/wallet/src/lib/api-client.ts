import { createApiSessions } from "@repo/api-client/session";

import { ENV } from "#/config/env";

/** The wallet's API sessions (the `wallet` kind) and the clients that send them. */
export const { getApiSession, apiClient } = createApiSessions({
  baseUrl: ENV.apiUrl,
  kind: "wallet",
});
