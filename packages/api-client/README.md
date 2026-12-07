# `@repo/api-client`

The apps' client for our [API](../../apps/api/README.md): an [Eden Treaty](https://elysiajs.com/eden/treaty/overview) client typed from the API's routes, and the API sessions it sends. Plain TypeScript: no React, no env, no texts. Each app builds its own in `src/lib/api-client.ts`.

- `/client`: `createApiClient({ baseUrl, fetcher? })`, `resolveApiBaseUrl`. The only module that imports Eden and the API.
- `/session`: `createApiSessions({ baseUrl, kind })`: opens and caches sessions and builds clients that send them.
- `/errors`: `unwrap` (a Treaty answer into its data, or an `ApiError`) and `isApiError`.

```ts
export const { getApiSession, apiClient } = createApiSessions({
  baseUrl: ENV.apiUrl,
  kind: "wallet",
}); // or "merchant"

export const getMerchant = ({
  api,
  signal,
}: {
  api: ApiClient;
  signal?: AbortSignal;
}) => api.merchant.me.get({ fetch: { signal } }).then(unwrap); // { address: string; name: string }
```

## Sessions

`getApiSession({ identity, address })` trades the identity token (an `IdTokenSource`, `{ getIdToken() }`; it names no provider) for a session: `wallet` at `POST /auth/session`, `merchant` at `POST /auth/merchant-session` (see the API's [sessions](../../apps/api/README.md#sessions)).

- Cached in memory only (never `localStorage`), one per address and per `createApiSessions`, renewed a minute before it expires. Concurrent calls share one request; a failure isn't cached.
- It rejects with `ApiSessionError`: `status`, and `code` when the endpoint declares it (an unregistered merchant is `{ status: 403, code: "not_a_merchant" }`; a 429 is `rate_limited` with `retryAfterMs`, and nothing retries it on its own). Without a response, both are undefined and the cause is in `cause`.

## Requests

`apiClient({ identity, address })` sends the session as bearer. On a **401** it opens a new session and retries once; on anything else, a 403 included, it doesn't. Don't open sessions in a loop: each attempt reads the registry on-chain and the API answers 429 past its limit.

Treaty never rejects: it returns `{ data, error, response }`. The apps don't read that: each call is one line ending in `.then(unwrap)`, which resolves to the route's data, typed, or rejects with an `ApiError`:

| Field          | With a response                                   | Without one (unreachable, session refused, aborted) |
| -------------- | ------------------------------------------------- | --------------------------------------------------- |
| `status`       | The response's status                             | `undefined`                                         |
| `code`         | `body.error` when it's a string (a proxy's: none) | `undefined`                                         |
| `body`         | The body, untrusted: parse it to read more        | `undefined`                                         |
| `retryAfterMs` | From `Retry-After` (429)                          | `undefined`                                         |
| `cause`        | —                                                 | What failed (an `ApiSessionError` for the session)  |

So a route's own 503 (`rpc_unavailable`) has a `status`; a request with no response has none. What an error means is the caller's business (`isApiError`): the hook or process turns it into its own states.

## The API's types

`client.ts` imports `App` and `SessionKind` from `api/app` with `import type`: only types reach a bundle. The API exports `./app` under the `types` condition only, and lint lets only `client.ts` import Eden and the API (the apps' lint forbids both), so a route change in the API fails the apps' `lint` where they no longer match. `turbo boundaries` accepts the dependency but doesn't check "types only": the export and lint do. A new `SessionKind` fails `lint` in `session.ts` until it has an endpoint.

`client.ts` resolves a relative `baseUrl` (`/api`) against the page origin and sets `parseDate: false`, so dates stay strings, as the API types them. Elysia's declarations import from `bun`, so Bun's types reach the type-checker here and in the apps (hence the `Fetcher` type); lint forbids the `Bun` global. Bump `@elysiajs/eden` and `elysia` together with the API's.

```sh
aube run test --filter @repo/api-client
```
