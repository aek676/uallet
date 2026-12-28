<p align="center"><img src="docs/assets/logo.png" alt="Uallet" width="120"></p>

# Uallet

Monorepo ([Turborepo](https://turborepo.dev) + [aube](https://aube.jdx.dev)) for
the Uallet Solana wallet. Purpose and roadmap:
[`docs/overview.md`](docs/overview.md); how it fits together:
[`docs/architecture.md`](docs/architecture.md).

## Workspaces

- `apps/wallet`: the student wallet ([Vite](https://vite.dev) + React).
  [README](apps/wallet/README.md)
- `apps/merchant`: the shop app, which shows the QR to charge.
  [README](apps/merchant/README.md)
- `apps/api`: the backend ([Elysia](https://elysiajs.com) on
  [Bun](https://bun.com)). [README](apps/api/README.md)
- `tools/registry`: commands to register merchants on-chain, run with Bun.
  [README](tools/registry/README.md)
- `@repo/api-client`: the apps' typed API client and sessions.
  [README](packages/api-client/README.md)
- `@repo/embedded-wallet`: the apps' embedded wallet, an adapter per provider.
  [README](packages/embedded-wallet/README.md)
- `@repo/accounts`: account rules the API and the wallet share, no UI, no
  network. [README](packages/accounts/README.md)
- `@repo/payments`: shared payment logic, no UI, no network.
  [README](packages/payments/README.md)
- `@repo/i18n`: the texts in English and Spanish
  ([Paraglide JS](https://paraglidejs.com)). [README](packages/i18n/README.md)
- `@repo/ui`: [shadcn/ui](https://ui.shadcn.com) components (Base UI) and
  Tailwind v4 tokens.
- `@repo/oxlint-config`, `@repo/typescript-config`: shared lint and `tsconfig`
  bases. [README](packages/oxlint-config/README.md)

## Tooling

Run `mise trust && mise install` once: [mise](https://mise.jdx.dev) installs
everything the repo needs ([`mise.toml`](mise.toml)). Use aube as the package
manager: it installs the dependencies and runs every script.

- **Postgres and Mailpit:** the API's database and the inbox that catches its
  emails are local containers (Docker, or Podman with its socket):
  [`compose.yaml`](compose.yaml) includes each workspace's own file, and
  `aube run dev` starts them with the API
  ([details](apps/api/README.md#database)).
- **Production builds:** `aube run preview` builds the apps and the API and runs
  them with Postgres, on the same ports as `aube run dev` (stop it first).
  `--filter wallet` runs only the wallet, without the API. Turbo doesn't see
  changes in Infisical: after one, run `aube exec varlock load --clear-cache`,
  then add `--force`.
- **Tests:** `aube run test` needs no database but needs Chromium for the
  merchant's component tests and the wallet's passkey and sign-up tests
  (`aube --filter merchant exec playwright install chromium`).
  `aube run test:integration` runs the tests that need Postgres or Mailpit, each
  run on its own Testcontainers containers (Docker).
  `aube run test:ui --filter <workspace>` opens
  [Vitest's UI](https://vitest.dev/guide/ui) in watch mode (`BROWSER=none` just
  prints the URL).

## Environment variables

Each app declares its variables in a committed `.env.schema` and imports the
shared ones from the root [`.env.schema`](.env.schema).
[Varlock](https://varlock.dev)'s Vite plugin validates them on `dev`, `build`
and `test` (in `api`, `varlock/auto-load` does at startup) and generates
`apps/*/env.d.ts` (git-ignored; `lint` regenerates it with `varlock codegen`).

| Environment  | `APP_ENV`               | Values from                                    |
| ------------ | ----------------------- | ---------------------------------------------- |
| Development  | `development` (default) | Infisical, project `uallet`, environment `dev` |
| Tests and CI | `test`                  | The committed `.env.test` files                |

`APP_ENV` is varlock's `$VARLOCK_ENV`: a test runner is detected as `test`, and
CI sets it in the workflow.

**Setup (once per machine).** Ask the team for the Infisical client secret, then
create a git-ignored `.env.local` at the repo root:

```sh
echo 'INFISICAL_CLIENT_SECRET=varlock(prompt)' > .env.local
aube exec varlock load            # validate and show the values (secrets masked)
```

Varlock prompts for the secret and stores it encrypted for this device.
Infisical values are cached for an hour (`varlock load --clear-cache`). To
override a value locally, set it in that app's `.env.local`. A new git worktree
(`git worktree add`, lazygit, Claude Code) gets a symlink to each of these
`.env.local` files (Lefthook's `post-checkout` hook), so it needs no setup.
`varlock reveal NAME` shows a secret without leaving it in the scrollback. The
pre-commit hook runs `varlock scan --staged`, which blocks a commit containing
the client secret.
