# `@repo/embedded-wallet`

The apps' embedded wallet, behind one interface: the session, login, logout, who the user is, a Kit signer and the identity token that opens the API session. The apps never import a provider's SDK; an adapter per provider does. React, with no env, no texts and nothing about students or merchants: each app passes its config and keeps its own login screen and rules (the wallet's university email check, say).

- `@repo/embedded-wallet/types`: `WalletSession`, `EmbeddedWallet`, `EmbeddedWalletAdapter`, `LoginRequest`, `WalletUser`, `IdTokenSource`.
- `@repo/embedded-wallet/react`: `useEmbeddedWallet()`, and for adapters `EmbeddedWalletContextProvider`.
- `@repo/embedded-wallet/web3auth`: `createWeb3AuthWallet(config)`, the [MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/) (formerly Web3Auth) adapter. The only provider today.

## The interface

```ts
const { session, login, logout } = useEmbeddedWallet();

switch (session.status) {
  case "loading": // the SDK is starting, or the account isn't ready yet
  case "error": // the SDK or the account failed to load: reloading retries
  case "logged-out":
  case "logged-in": // session.user, address, signer, identity
}
```

- **`login(request)`** takes `{ method: "email", email }` or `{ method: "google" }`. Call it straight from the click or submit handler, with no `await` before it: browsers block popups opened after other awaits. It resolves `true` once the provider's login has finished, `false` if the user closed it (no error to show), and rejects if it failed. `true` doesn't mean `logged-in` yet: the account may still be loading, and the session can still end in `error`. Follow `session`.
- **`logout()`** rejects if it failed, and then the user is still logged in. An adapter may reload the page to finish (Web3Auth does).
- **`signer`** only signs. The apps send through their own RPC, so another account can pay the fee later.
- **`identity`** (`getIdToken()`) has the shape of `IdTokenSource` of [`@repo/api-client`](../api-client/README.md): pass it to `apiClient({ identity, address })`. This package doesn't depend on that one.
- While `logged-in`, `address`, `signer` and `identity` keep their references, so they can key memos and effects (the API client, the session warm-up). `user` doesn't: Web3Auth fills it in after logging in, so it changes once.

There's no transaction version in the interface: payments are v0, fixed in `buildPaymentTransaction` (`@repo/payments/transfer`), which the API and the wallet share. Add it when a provider that signs v1 needs it (the smart wallet, #52).

## Choosing a provider

Each app chooses its adapter in one file, `src/lib/embedded-wallet.ts`, which passes it the app's config, and mounts its `Provider` above the router (`src/app/provider.tsx`):

```ts
const embeddedWallet = createWeb3AuthWallet({
  clientId: ENV.web3AuthClientId,
  chain: SOLANA_NETWORK.chain, // @repo/payments/config
  rpcUrl: ENV.solanaRpcUrl,
  wsUrl: ENV.solanaWsUrl,
  language: getLocale(),
});

export const EmbeddedWalletProvider = embeddedWallet.Provider;
```

Import the adapter statically, not with `import()`. A lazy adapter takes the SDK out of the main chunk, but every screen waits for it anyway, and it then starts downloading only after the main chunk runs: measured on the wallet, the home screen of a logged-in user showed about a second later (2.4 s instead of 1.3–1.4 s, with the session already open).

## Adding a provider

1. A folder, `src/<provider>/`, with its `adapter.tsx` exporting `create<Provider>Wallet(config): EmbeddedWalletAdapter`. Its `Provider` mounts the SDK, calls the SDK's hooks and renders `EmbeddedWalletContextProvider` with a memoized `EmbeddedWallet`. Keep the logic in plain modules with tests (as `src/web3auth/` does): there are no component tests.
2. Its subpath in `package.json#exports`, and the SDK in its `dependencies`.
3. The folder and the SDK's import prefix in `WALLET_PROVIDER_SDKS` (`packages/oxlint-config/lib/wallet-providers.ts`): lint then lets only that folder import the SDK, here and in the apps.
4. In each app, the entry in `src/lib/embedded-wallet.ts`. With a second provider, add the variable that chooses it there.

Each provider derives its own keys, so a person gets a different address on another one: the adapter makes the code portable, not the wallets.

## Web3Auth

`createWeb3AuthWallet({ clientId, chain, rpcUrl, wsUrl, language })` uses the "no modal" SDK (`@web3auth/no-modal`): the login UI is the app's own form. Both apps log in with the same project, so the same client ID (#41).

- **Network:** Sapphire Devnet. Sapphire Mainnet doesn't allow `localhost` origins.
- **Chain:** declared in [`src/web3auth/config.ts`](src/web3auth/config.ts), not in the dashboard, so the RPC comes from the app's env. Only `solana:devnet` (Web3Auth's chain `0x67`) for now: another `chain` fails type-checking until it's added there.
- **Language:** `language` sets Web3Auth's own screens (the email code); the apps pass their own, not the browser's.
- **Session:** the SDK starts and logs in, then the Solana account loads from its Wallet Standard wallet (`connection.solanaWallet`, [`src/web3auth/solana-account.ts`](src/web3auth/solana-account.ts)): a silent `standard:connect` loads the accounts lazily, and `standard:events` reports changes. It times out after 15 s (RPC down, DNS error...), so the screen doesn't wait forever. [`src/web3auth/session.ts`](src/web3auth/session.ts) turns both steps into one `WalletSession`.
- **Login:** `connectTo` with the auth connector (email passwordless with the email as hint, or Google), not `useWeb3AuthConnect().connect`, which swallows errors. Closing the popup is `WalletLoginError` code 5114 (`popupClosed()`), or a message saying "closed by the user", "user closed popup" or "cancel" ([`src/web3auth/login.ts`](src/web3auth/login.ts)): `connectTo` rejects with the raw error the connector emitted, which may not carry the code. Not just "closed": "Stream closed" is a real failure.
- **Identity token:** `getAuthTokenInfo()`, which the API verifies (see its [sessions](../../apps/api/README.md#sessions)).

```sh
aube run test --filter @repo/embedded-wallet
```

### Known issues

- **It signs without asking.** The wallet never shows the transaction: the app's confirmation screen is the user's only check, and the app must check what it signs (the wallet app compares the API's transaction with its own).
- **It only signs `legacy` and v0 transactions**, so payments can't use v1.
- **Logging out reloads the page.** In `@web3auth/no-modal` 11.4.3, logging in again in the same page after a logout completes the Google flow but never emits `CONNECTED`, so the login would spin forever. It reloads only if the logout worked: otherwise it rejects, since the session would survive the reload.
- **Logging out waits for the identity token.** While an API session is being opened, `getAuthTokenInfo()` holds the SDK in `authorizing` for a network request, and `logout()` throws "No wallet is connected" meanwhile. Logging out waits for it to finish, up to 10 s ([`src/web3auth/wait-for-authorization.ts`](src/web3auth/wait-for-authorization.ts)): a request that fails halfway leaves the status there for good, and logging out then fails until the page is reloaded.
- **The identity token lasts 24 hours** from login, and the SDK doesn't renew it. After that, opening an API session fails until the user logs in again.
