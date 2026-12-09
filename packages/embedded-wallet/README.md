# `@repo/embedded-wallet`

The apps' embedded wallet behind one interface (session, login, logout, user, a Kit signer, the identity token that opens the API session), with an adapter per provider. The apps never import a provider's SDK. React, no env, no texts, nothing about students or merchants: each app passes its config and keeps its own login screen and rules.

- `@repo/embedded-wallet/types`, `/react` (`useEmbeddedWallet()`, and `EmbeddedWalletContextProvider` for adapters), `/web3auth` (`createWeb3AuthWallet(config)`: [MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/), formerly Web3Auth; the only provider today).

```ts
const { session, login, logout } = useEmbeddedWallet();
// session.status: "loading" | "error" (reloading retries) | "logged-out" | "logged-in" (user, address, signer, identity)
```

- **`login(request)`** takes `{ method: "email", email }` or `{ method: "google" }`. Call it straight from the click or submit handler, with no `await` before it: browsers block popups opened after other awaits. It resolves `true` when the login finished, `false` if the user closed it, and rejects on failure. `true` isn't `logged-in` yet: follow `session`.
- **`logout()`** rejects if it failed (the user is still logged in); an adapter may reload the page.
- **`signer`** only signs: the apps send through their own RPC.
- **`identity`** (`getIdToken()`) has the shape of `IdTokenSource` of [`@repo/api-client`](../api-client/README.md); this package doesn't depend on it.
- While `logged-in`, `address`, `signer` and `identity` keep their references (safe as memo and effect keys); `user` changes once, when Web3Auth fills it in.
- Payments are v0, fixed in `buildPaymentTransaction`: there's no transaction version here until a provider that signs v1 needs it (the smart wallet, #52).

## Choosing and adding a provider

Each app picks its adapter in one file, `src/lib/embedded-wallet.ts` (`createWeb3AuthWallet({ clientId, chain: SOLANA_NETWORK.chain, rpcUrl, wsUrl, language })`) and mounts its `Provider` above the router. **Import the adapter statically**: loading it with `import()` made the home screen show ~1 s later (2.4 s against 1.3–1.4 s).

To add one: a folder `src/<provider>/` with `adapter.tsx` exporting `create<Provider>Wallet(config): EmbeddedWalletAdapter` (its `Provider` mounts the SDK and renders `EmbeddedWalletContextProvider` with a memoized `EmbeddedWallet`; keep logic in tested plain modules), its subpath in `package.json#exports` and the SDK in `dependencies`, the folder and SDK prefix in `WALLET_PROVIDER_SDKS` (`packages/oxlint-config/lib/wallet-providers.ts`, so lint lets only that folder import it), and an entry in each app's `src/lib/embedded-wallet.ts`. Each provider derives its own keys: a person gets a different address on another one.

## Web3Auth

Uses the "no modal" SDK (`@web3auth/no-modal`): the login UI is the app's. Both apps use the same project (#41), network **Sapphire Devnet** (Mainnet doesn't allow `localhost`).

- **Chain:** declared in [`src/web3auth/config.ts`](src/web3auth/config.ts), not in the dashboard, so the RPC comes from the app's env. Only `solana:devnet` for now.
- **Session:** after login, the Solana account loads from the SDK's Wallet Standard wallet (a silent `standard:connect`), with a 15 s timeout so the screen doesn't wait forever.
- **Login:** `connectTo` with the auth connector, not `useWeb3AuthConnect().connect`, which swallows errors. A closed popup is `WalletLoginError` 5114 or a message saying "closed by the user", "user closed popup" or "cancel" ([`login.ts`](src/web3auth/login.ts)); "Stream closed" is a real failure.
- **Identity token:** `getAuthTokenInfo()`, verified by the API. It lasts 24 h and the SDK doesn't renew it.
- **Wallet Services** (`walletServicesConfig` in `config.ts`, so the dashboard can't change them): signing without confirmation (`confirmationStrategy: "auto-approve"`, see below) and no key export (`enableKeyExport: false`).

```sh
aube run test --filter @repo/embedded-wallet
```

### Known issues

- **It signs without asking**: the app's confirmation screen is the only check, and the app must check what it signs. Any script running in the app's page can sign too. Web3Auth's confirmation (`"modal"`, tried in 11.4.3) can't replace it: it charges the transaction's whole fee to the signer, ignoring the fee payer, so a student with no SOL sees "Insufficient Balance" and can't sign a sponsored payment. It also doesn't show the amount of a token it doesn't know (Circle's EURC on devnet). Wallet Services needs the Growth plan in production.
- **It only signs `legacy` and v0 transactions**: no v1.
- **Logging out reloads the page.** In `@web3auth/no-modal` 11.4.3, logging in again in the same page after a logout never emits `CONNECTED`. It reloads only if the logout worked.
- **Logging out waits for the identity token** (up to 10 s, [`wait-for-authorization.ts`](src/web3auth/wait-for-authorization.ts)): while an API session is being opened, `getAuthTokenInfo()` holds the SDK in `authorizing` and `logout()` throws "No wallet is connected". A request that fails halfway leaves it there until the page reloads.
