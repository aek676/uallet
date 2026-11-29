# `@repo/api-client`

The apps' client for our [API](../../apps/api/README.md): an [Eden Treaty](https://elysiajs.com/eden/treaty/overview) client typed from the API's routes, and the API sessions it sends. Plain TypeScript: no React, no env, no texts. Each app builds its own in `src/lib/api-client.ts`, with its env and its kind of session.

- `@repo/api-client/client`: `createApiClient({ baseUrl, fetcher? })`, the typed client, and `resolveApiBaseUrl`. The only module that imports Eden and the API.
- `@repo/api-client/session`: `createApiSessions({ baseUrl, kind })`, which opens and caches sessions and builds clients that send them.

```ts
// apps/<app>/src/lib/api-client.ts
import { createApiSessions } from "@repo/api-client/session";

import { ENV } from "#/config/env";

export const { getApiSession, apiClient } = createApiSessions({
  baseUrl: ENV.apiUrl,
  kind: "wallet", // or "merchant"
});
```

## Sessions

The app trades the user's identity token for a session of ours (see the API's [sessions](../../apps/api/README.md#sessions)):

| `kind`     | Opens it at                   | The API also answers                                                      |
| ---------- | ----------------------------- | ------------------------------------------------------------------------- |
| `wallet`   | `POST /auth/session`          | 400, 401, 429 `rate_limited`                                              |
| `merchant` | `POST /auth/merchant-session` | 400, 401, 403 `not_a_merchant`, 429 `rate_limited`, 503 `rpc_unavailable` |

- **Identity.** `getApiSession({ identity, address })`, where `identity` is an `IdTokenSource`: `{ getIdToken(): Promise<string> }`. It names no wallet provider: the session of [`@repo/embedded-wallet`](../embedded-wallet/README.md) has one (`identity`), with the same shape, and this package doesn't depend on that one.
- **Cache.** In memory only (never `localStorage`), one session per address and per `createApiSessions`, renewed a minute before it expires. Concurrent calls share one request; a failure isn't cached.
- **Refused.** `getApiSession` rejects with `ApiSessionError`: `status`, and `code` when the status is one the endpoint declares (so a proxy's 502 or a 403 from the wallet's endpoint carries none). An unregistered merchant is `{ status: 403, code: "not_a_merchant" }`. Too many sessions opened for one address (or, for merchants, too many registry reads overall) is `{ status: 429, code: "rate_limited", retryAfterMs }`, from the API's `Retry-After` (see its [rate limits](../../apps/api/README.md#rate-limits)); nothing retries it on its own. Without a response (the API unreachable, the identity token unavailable), `status` and `code` are undefined and the cause is in `cause`.

## Requests

`apiClient({ identity, address })` is a Treaty client that sends the session as bearer. On a **401** (the session key changed, the clocks disagree, the session expired) it opens a new session and retries once; on anything else, including a 403, it doesn't. Treaty returns HTTP errors as values, `{ data, error }`:

```ts
const { data, error, response } = await api.merchant.me.get();

if (error) {
  // error.status is a status the route declares and error.value its body,
  // or 503 with what was thrown in error.value and `response` undefined:
  // an ApiSessionError when the session couldn't be opened.
  return;
}
data.name; // typed
```

A 503 can mean two things: the route's own 503 (`rpc_unavailable`, with a `response`), or Treaty's for a request that never got one (`response` undefined, the cause in `error.value`). For a merchant, a session refused because it's no longer registered is `error.value instanceof ApiSessionError` with `code: "not_a_merchant"`; a 403 from the route itself is `response.status` 403. Either way, don't open sessions in a loop: each attempt reads the registry on-chain, and the API answers 429 past its limit; wait `retryAfterMs` before trying again.

## The API's types

`client.ts` imports `App` and `SessionKind` from `api/app` with `import type`: only types reach a bundle, no server code. `SessionKind` is the API's own list of session kinds, so a kind it adds fails `lint` in `session.ts` until it has an endpoint there. The API exports `./app` under the `types` condition only, so a value import type-checks but fails to resolve. Lint (`@repo/oxlint-config/api-client`) lets only `client.ts` import Eden and the API, the API only for its types, and the apps' lint (`react-app`) forbids importing either. Changing a route in the API changes these types, so the apps' `lint` fails where they no longer match. `turbo boundaries` accepts this package depending on the `api` app, but doesn't check "types only": the export and lint do.

`client.ts` resolves a relative `baseUrl` (`/api`) against the page origin (Treaty would prefix `https://`) and sets `parseDate: false`, so dates stay strings, as the API's schemas type them.

Elysia's declarations import from `bun`, so Bun's global types reach the type-checker of this package and of the apps, though they run in browsers (hence the `Fetcher` type). Lint forbids the `Bun` global. `@elysiajs/eden` and `elysia` (types only, a dev dependency) must be bumped together with the API's Elysia.

```sh
aube run test --filter @repo/api-client
```
