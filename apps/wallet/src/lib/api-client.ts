import { type ApiClient, createApiClient } from "@repo/api-client/client";
import { createApiSessions } from "@repo/api-client/session";

import { ENV } from "#/config/env";

export const { getApiSession, apiClient } = createApiSessions({
  baseUrl: ENV.apiUrl,
  kind: "wallet",
});

/**
 * For the routes that need no session (sign-up). A function: a relative URL is
 * resolved against the page, which tests in Node don't have.
 */
export const anonymousApiClient = (): ApiClient =>
  createApiClient({ baseUrl: ENV.apiUrl });
