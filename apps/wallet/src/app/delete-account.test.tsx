import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { AppProvider } from "#/app/provider";
import { routeTree } from "#/app/route-tree.gen";
import {
  deletionBody,
  fakeAccountApi,
  STUDENT,
} from "#/features/account/testing/fake-api";
import { formatEuros } from "#/lib/format";
import { createPasskey } from "#/lib/passkey";
import { m } from "#/paraglide/messages.js";
import { authenticator } from "#/testing/authenticator";
import { fromBase64Url, toBase64Url } from "#/utils/base64-url";

/** `VITE_PASSKEY_WALLET`, per test. */
const flag = vi.hoisted(() => ({ passkeyWallet: true }));

vi.mock("#/config/env", async (importOriginal) => {
  const { ENV } = await importOriginal<typeof import("#/config/env")>();
  return {
    ENV: {
      ...ENV,
      get passkeyWallet() {
        return flag.passkeyWallet;
      },
    },
  };
});

/** An embedded wallet already logged in, for the flag off. */
vi.mock("#/lib/embedded-wallet", async () => {
  const { address, createNoopSigner } = await import("@solana/kit");
  const { EmbeddedWalletContextProvider } =
    await import("@repo/embedded-wallet/react");
  const account = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
  return {
    EmbeddedWalletProvider: ({ children }: { children: React.ReactNode }) => (
      <EmbeddedWalletContextProvider
        value={{
          session: {
            status: "logged-in",
            user: { email: "ana@inlumine.ual.es" },
            address: account,
            signer: createNoopSigner(account),
            identity: { getIdToken: () => Promise.resolve("id-token") },
          },
          login: () => Promise.resolve(true),
          logout: () => Promise.resolve(),
        }}
      >
        {children}
      </EmbeddedWalletContextProvider>
    ),
  };
});

/** What the chain says of the balance, which a test sets. */
const balance = vi.hoisted(() => {
  type State = {
    amount: bigint | undefined;
    error: Error | undefined;
    refreshing: boolean;
  };
  const listeners = new Set<() => void>();
  const store = {
    state: { amount: 0n, error: undefined, refreshing: false } as State,
    /** What the next refresh finds. */
    next: undefined as State | undefined,
    refreshes: 0,
    set(state: Partial<State>) {
      store.state = {
        amount: undefined,
        error: undefined,
        refreshing: false,
        ...state,
      };
      for (const listener of listeners) listener();
    },
    refresh: () => {
      store.refreshes += 1;
      if (store.next) store.set(store.next);
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return store;
});

vi.mock("#/features/balance/hooks/use-payment-token-balance", () => ({
  usePaymentTokenBalance: () => ({
    ...useSyncExternalStore(balance.subscribe, () => balance.state),
    refresh: balance.refresh,
  }),
}));

let api: ReturnType<typeof fakeAccountApi>;

beforeEach(async () => {
  flag.passkeyWallet = true;
  balance.set({ amount: 0n });
  balance.next = undefined;
  balance.refreshes = 0;
  api = fakeAccountApi();
  api.session = STUDENT;
  await authenticator.add();
});

afterEach(async () => {
  await authenticator.remove();
  vi.unstubAllGlobals();
});

async function open(path = "/delete-account") {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await render(
    <AppProvider>
      <RouterProvider router={router} />
    </AppProvider>,
  );
  return router;
}

/** The passkey on the device, which is the wallet's. */
async function register() {
  api.register(await createPasskey(STUDENT.email));
}

const button = (name: string) =>
  page.getByRole("button", { name, exact: true });
const heading = (name: string) => page.getByRole("heading", { name });
const deleteButton = () => button(m.wallet_delete_account());
const alert = () => page.getByRole("alert");

/** Once the nonce is there. */
async function tapDelete() {
  await expect.element(deleteButton()).toBeEnabled();
  await deleteButton().click();
}

const nonces = () => api.sent("POST /accounts/challenges").length;
const deletions = () => api.sent("POST /accounts/deletion");

async function signCount() {
  const [credential] = await authenticator.credentials();
  return credential?.signCount;
}

/** Logged out: the login in place of the app. */
const loggedOut = () => button(m.wallet_login_passkey());

describe("deleting the account", () => {
  it("is reached from the profile", async () => {
    await open("/profile");

    // Links drawn as buttons, like the app's other ones.
    await button(m.wallet_delete_account()).click();

    await expect.element(heading(m.wallet_delete_title())).toHaveFocus();
    await button(m.wallet_back()).click();
    await expect.element(button(m.log_out())).toBeVisible();
  });

  it("deletes with one tap and lands on the login, saying so", async () => {
    await register();
    const before = await signCount();
    const router = await open();

    await tapDelete();

    await expect.element(page.getByText(m.wallet_delete_done())).toBeVisible();
    await expect.element(loggedOut()).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
    expect(api.deleted).toBe(true);
    expect(deletions()).toHaveLength(1);
    expect(await signCount()).toBe((before ?? 0) + 1);
    // The session's end is known from the answer: no request to log out.
    expect(api.sent("DELETE /accounts/session")).toHaveLength(0);
  });

  it("has the passkey sign exactly the deletion of that nonce", async () => {
    await register();
    await open();

    await tapDelete();

    await expect.element(loggedOut()).toBeVisible();
    const { nonce, assertion } = deletionBody.parse(deletions()[0]?.body);
    const clientData: unknown = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(fromBase64Url(assertion.clientDataJson)),
      ),
    );
    expect(clientData).toMatchObject({
      challenge: toBase64Url(
        new TextEncoder().encode(`uallet:delete:v1:${nonce}`),
      ),
    });
  });

  it("says the balance has to be zero, with no nonce nor button", async () => {
    balance.set({ amount: 1_500_000n });
    await open();

    await expect
      .element(alert())
      .toHaveTextContent(
        m.wallet_delete_balance({ amount: formatEuros(1_500_000n, 6) }),
      );
    await expect.element(deleteButton()).not.toBeInTheDocument();
    expect(nonces()).toBe(0);
  });

  it("waits for the balance, then asks for the nonce", async () => {
    balance.set({ refreshing: true });
    await open();

    await expect.element(deleteButton()).toBeDisabled();
    expect(nonces()).toBe(0);

    balance.set({ amount: 0n });
    await expect.element(deleteButton()).toBeEnabled();
    expect(nonces()).toBe(1);
  });

  it("offers to read an unknown balance again", async () => {
    balance.set({ error: new Error("RPC down") });
    balance.next = { amount: 0n, error: undefined, refreshing: false };
    await open();

    await expect
      .element(alert())
      .toHaveTextContent(m.wallet_balance_load_failed());
    await expect.element(deleteButton()).not.toBeInTheDocument();
    expect(nonces()).toBe(0);

    await button(m.retry()).click();

    await expect.element(deleteButton()).toBeEnabled();
    expect(nonces()).toBe(1);
  });

  it("shows the balance the API found", async () => {
    await register();
    api.failures["POST /accounts/deletion"] = [
      { status: 409, error: "balance_not_zero" },
    ];
    balance.next = { amount: 250_000n, error: undefined, refreshing: false };
    await open();

    await tapDelete();

    await expect
      .element(alert())
      .toHaveTextContent(
        m.wallet_delete_balance({ amount: formatEuros(250_000n, 6) }),
      );
    await expect.element(deleteButton()).not.toBeInTheDocument();
    await expect.element(button(m.retry())).not.toBeInTheDocument();
    expect(balance.refreshes).toBe(1);
    expect(api.session).toEqual(STUDENT);
  });

  it.each([
    [
      "an unavailable chain",
      { status: 503, error: "rpc_unavailable" },
      m.wallet_request_failed(),
    ],
    ["no answer", "network", m.wallet_request_offline()],
  ] as const)(
    "sends the same signature again after %s",
    async (_name, failure, text) => {
      await register();
      api.failures["POST /accounts/deletion"] = [failure];
      await open();
      await tapDelete();

      await expect.element(alert()).toHaveTextContent(text);
      const before = await signCount();
      expect(nonces()).toBe(1);
      await button(m.retry()).click();

      await expect.element(loggedOut()).toBeVisible();
      const [first, second] = deletions();
      expect(second?.body).toEqual(first?.body);
      expect(await signCount()).toBe(before);
      expect(api.deleted).toBe(true);
    },
  );

  it("doesn't let the student leave while it's on its way", async () => {
    await register();
    const answer = Promise.withResolvers<undefined>();
    api.hold = answer.promise;
    const router = await open();
    await tapDelete();
    await expect.poll(() => deletions()).toHaveLength(1);

    await button(m.wallet_back()).click();

    await expect
      .element(page.getByText(m.wallet_delete_in_progress()))
      .toBeVisible();
    expect(router.state.location.pathname).toBe("/delete-account");
    answer.resolve(undefined);
    await expect.element(loggedOut()).toBeVisible();
    expect(router.state.location.pathname).toBe("/");
  });

  it("takes a closed prompt as a choice, not an error", async () => {
    await register();
    await authenticator.setVerified(false);
    await open();
    await tapDelete();

    await expect
      .element(page.getByText(m.wallet_passkey_cancelled()))
      .toBeVisible();
    await expect.element(alert()).not.toBeInTheDocument();
    expect(deletions()).toHaveLength(0);

    await authenticator.setVerified(true);
    await tapDelete();
    await expect.element(loggedOut()).toBeVisible();
  });

  it("says another passkey isn't this wallet's", async () => {
    const wallets = await createPasskey(STUDENT.email);
    // Another device, whose passkey isn't the wallet's.
    await authenticator.remove();
    await authenticator.add();
    await createPasskey(STUDENT.email);
    api.register(wallets);
    await open();

    await tapDelete();

    await expect
      .element(alert())
      .toHaveTextContent(m.wallet_delete_other_passkey());
    expect(api.deleted).toBe(false);
    // With a new nonce, ready for the right one.
    await expect.element(deleteButton()).toBeEnabled();
    expect(nonces()).toBe(2);
  });

  it("doesn't claim it after a lost answer had deleted it", async () => {
    await register();
    api.loseAnswer = true;
    await open();
    await tapDelete();
    await expect.element(alert()).toHaveTextContent(m.wallet_request_offline());

    await button(m.retry()).click();

    await expect
      .element(page.getByText(m.wallet_session_ended()))
      .toBeVisible();
    await expect.element(loggedOut()).toBeVisible();
    await expect
      .element(page.getByText(m.wallet_delete_done()))
      .not.toBeInTheDocument();
  });

  it("never claims it deleted the account after a 401", async () => {
    await register();
    api.failures["POST /accounts/deletion"] = [
      { status: 401, error: "invalid_session" },
    ];
    await open();

    await tapDelete();

    await expect
      .element(page.getByText(m.wallet_session_ended()))
      .toBeVisible();
    await expect.element(loggedOut()).toBeVisible();
    await expect
      .element(page.getByText(m.wallet_delete_done()))
      .not.toBeInTheDocument();
  });
});

describe("with the passkey wallet off", () => {
  beforeEach(() => {
    flag.passkeyWallet = false;
  });

  it("has no /delete-account", async () => {
    await open();

    await expect.element(heading(m.not_found_title())).toBeVisible();
    await expect.element(deleteButton()).not.toBeInTheDocument();
    expect(nonces()).toBe(0);
  });

  it("has no link to it in Profile", async () => {
    await open("/profile");

    await expect.element(button(m.log_out())).toBeVisible();
    await expect
      .element(button(m.wallet_delete_account()))
      .not.toBeInTheDocument();
  });
});
