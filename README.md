# Uallet

Monorepo ([Turborepo](https://turborepo.dev) + [aube](https://aube.jdx.dev)) for the Uallet Solana wallet. Purpose and roadmap: [`docs/overview.md`](docs/overview.md); how it fits together: [`docs/architecture.md`](docs/architecture.md). Conventions for agents: [`AGENTS.md`](AGENTS.md).

## Workspaces

- `apps/wallet`: the student wallet ([Vite](https://vite.dev) + React). [README](apps/wallet/README.md)
- `apps/merchant`: the shop app, which shows the QR to charge. [README](apps/merchant/README.md)
- `apps/api`: the backend ([Elysia](https://elysiajs.com) on [Bun](https://bun.com)). [README](apps/api/README.md)
- `tools/registry`: commands to register merchants on-chain, run with Bun. [README](tools/registry/README.md)
- `@repo/api-client`: the apps' typed API client and sessions. [README](packages/api-client/README.md)
- `@repo/embedded-wallet`: the apps' embedded wallet, an adapter per provider. [README](packages/embedded-wallet/README.md)
- `@repo/payments`: shared payment logic, no UI, no network. [README](packages/payments/README.md)
- `@repo/i18n`: the texts in English and Spanish ([Paraglide JS](https://paraglidejs.com)). [README](packages/i18n/README.md)
- `@repo/ui`: [shadcn/ui](https://ui.shadcn.com) components (Base UI) and Tailwind v4 tokens.
- `@repo/oxlint-config`, `@repo/typescript-config`: shared lint and `tsconfig` bases. [README](packages/oxlint-config/README.md)

## Tooling

aube installs everything and runs every script; don't use `bun install`, `bun add` or `bunx`. Node (the version in `devEngines`, which aube provides) runs the tooling, the dev servers and all tests. [Bun](https://bun.com) 1.4.x only runs `apps/api` and `tools/registry`. aube, Bun and [OpenTunnel](apps/wallet/README.md#on-a-phone) are pinned in [`mise.toml`](mise.toml): with [mise](https://mise.jdx.dev), run `mise trust && mise install` once (personal tools for this repo go in the git-ignored `mise.local.toml`); without it, install the same versions by hand.

Type-checking is run by Oxlint (`--type-check`) as part of `lint`, not by `tsc`. Formatting is Oxfmt; env variables are [Varlock](https://varlock.dev) with development values in [Infisical](https://infisical.com).

- **Postgres:** the API's database is a local container (Docker, or Podman with its socket): [`compose.yaml`](compose.yaml) includes each workspace's own file, and `aube run dev` starts it with the API ([details](apps/api/README.md#database)).
- **Tests:** `aube run test` needs no database but needs Chromium for the merchant's component tests (`aube --filter merchant exec playwright install chromium`). `aube run test:integration` runs the tests that need Postgres, each run on its own Testcontainers container (Docker). `aube run test:ui --filter <workspace>` opens [Vitest's UI](https://vitest.dev/guide/ui) in watch mode (`BROWSER=none` just prints the URL).

## Environment variables

Each app declares its variables in a committed `.env.schema` and imports the shared ones from the root [`.env.schema`](.env.schema). The Vite plugin validates them on `dev`, `build` and `test` (in `api`, `varlock/auto-load` does at startup) and generates `apps/*/env.d.ts` (git-ignored; `lint` regenerates it with `varlock codegen`).

| Environment  | `APP_ENV`               | Values from                                    |
| ------------ | ----------------------- | ---------------------------------------------- |
| Development  | `development` (default) | Infisical, project `uallet`, environment `dev` |
| Tests and CI | `test`                  | The committed `.env.test` files                |

`APP_ENV` is varlock's `$VARLOCK_ENV`: a test runner is detected as `test`, and CI sets it in the workflow.

**Setup (once per machine).** Ask the team for the Infisical client secret, then create a git-ignored `.env.local` at the repo root:

```sh
echo 'INFISICAL_CLIENT_SECRET=varlock(prompt)' > .env.local
aube exec varlock load            # validate and show the values (secrets masked)
```

Varlock prompts for the secret and stores it encrypted for this device. Infisical values are cached for an hour (`varlock load --clear-cache`). To override a value locally, set it in that app's `.env.local`. `varlock reveal NAME` shows a secret without leaving it in the scrollback. The pre-commit hook runs `varlock scan --staged`, which blocks a commit containing the client secret.

## Design system

Tokens live in `packages/ui/src/styles/globals.css` (the Stitch palette, light mode only, plus `success`, `warning` and `*-muted` tints; fonts; `--radius`); components use only semantic classes (`bg-primary`, `text-muted-foreground`; the apps never use `dark:`, and the `dark:` classes shadcn's components ship with never apply) and are imported as `@repo/ui/components/<name>`. Each app imports `@repo/ui/globals.css` once. A look that repeats (an amount, an icon in a circle, a status badge, a top bar) is a component or a variant in `@repo/ui`, as shadcn/ui expects you to edit its code: in the apps, `className` places and spaces things and `cn` (`@repo/ui/lib/utils`) merges it, it doesn't restyle. The designs are the Stitch projects "Uallet Wallet" and "Uallet Merchant": screens with no feature behind them (top up, sales, cash out, receipts) aren't built.

### Adding shadcn/ui components

Run the CLI **from `packages/ui`**, with aube activated (the shadcn CLI doesn't support aube yet, [#1](https://github.com/aek676/uallet/issues/1)):

```sh
eval "$(aube activate zsh)"   # once per shell
cd packages/ui
aubx shadcn@latest add <component>
```

- shadcn installs missing dependencies with `npm`. `aube activate` puts aube's `npm` shim first in `PATH` (and, since 2.10.1, keeps it there under `aubx`); without it the real `npm` fails on `catalog:` specifiers (`EUNSUPPORTEDPROTOCOL`).
- The `aube` on your `PATH` must be ≥ 2.10.1: the shim runs that binary, not the one pinned in `devEngines` (2.9.0 fails with `unknown option '--no-audit'`). Check with `aube --version` outside the repo.
- Not from the apps: shadcn only finds workspaces through `pnpm-workspace.yaml` or `package.json#workspaces`, not `aube-workspace.yaml`. From the root it asks to create a `components.json` (answer no); from an app it fails with `Could not resolve the following aliases`.

shadcn adds dependencies with a plain version range: move them to a catalog in `aube-workspace.yaml` if other packages share them.
