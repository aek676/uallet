import { createApiSessions } from "@repo/api-client/session";

import { ENV } from "#/config/env";

export const { getApiSession, apiClient } = createApiSessions({
  baseUrl: ENV.apiUrl,
  kind: "merchant",
});
