# `@repo/i18n`

The apps' texts in English (base) and Spanish, as one
[Paraglide JS](https://paraglidejs.com) project
([monorepo "Pattern 1"](https://paraglidejs.com/monorepo#pattern-1-each-package-compiles-recommended)):
this package holds the project and the messages, and each app compiles them into
its own `src/paraglide` (git-ignored; the Vite plugin on `dev`, `build` and
`test`, `codegen` for `lint`).

- `project.inlang/`: the languages and the compiler options, loaded from this
  package's `node_modules` so compiling needs no network.
- `messages/{en,es}.json`: one catalog for all the apps.
- `@repo/i18n/locales`: `Locale`, each language's own name and the tag `Intl`
  formats with (`en-US`, `es-ES`).

## In an app

- The language is the one picked in the header menu, else the browser's if it's
  Spanish, else English. Changing it reloads the page. The detected language is
  saved on the first visit (`localStorage`, `uallet:locale`): a device keeps it
  until someone picks another. Tests outside a browser get English.
- `m.<key>()` from `#/paraglide/messages.js` returns a text in the current
  language. Texts built outside a render (Zod errors, lookup tables) must be
  functions, so they use the language at the time.
- Amounts, numbers and dates go through `#/lib/format`.

## Adding a text

1. Add the key to **both** `messages/en.json` and `messages/es.json`: the tests
   fail otherwise (Paraglide would fall back to English silently).
2. Prefix it with the app (`merchant_…`, `wallet_…`); only texts that read the
   same everywhere go without (`retry`, `cancel`).

Plurals use [variants](https://paraglidejs.com/variants); amounts are formatted
by the app and passed as parameters.

## Adding a language

Add it to `locales` in `project.inlang/settings.json` and to `LOCALES`,
`LANGUAGE_NAMES` and `INTL_LOCALES` in `src/locales.ts`, then translate every
message. Tests and the apps' type-check catch a mismatch.
