import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StudentGate } from "#/features/auth/components/student-gate";
import {
  fakeLoginApi,
  loginBody,
  STUDENT,
} from "#/features/auth/testing/fake-api";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import { createPasskey } from "#/lib/passkey";
import { queryConfig, STUDENT_SESSION_KEY } from "#/lib/query-client";
import { m } from "#/paraglide/messages.js";
import { authenticator } from "#/testing/authenticator";
import { fromBase64Url, toBase64Url } from "#/utils/base64-url";

let api: ReturnType<typeof fakeLoginApi>;
let queryClient: QueryClient;

beforeEach(async () => {
  api = fakeLoginApi();
  await authenticator.add();
});

afterEach(async () => {
  await authenticator.remove();
  vi.unstubAllGlobals();
});

function Inside() {
  const { address, user, payer } = useConnectedAccount();
  return <p>{`${user.email} ${address} ${payer ? "pays" : "can't pay"}`}</p>;
}

const inside = () =>
  page.getByText(`${STUDENT.email} ${STUDENT.address} can't pay`);

async function open() {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => (
          <StudentGate>
            <Inside />
          </StudentGate>
        ),
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/sign-up",
        component: () => "Sign-up page",
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  queryClient = new QueryClient({ defaultOptions: queryConfig });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

/** A passkey on the device, of an account with a wallet. */
async function register() {
  const passkey = await createPasskey(STUDENT.email);
  api.register(passkey);
  return passkey;
}

const button = (name: string) => page.getByRole("button", { name });
const link = (name: string) => page.getByRole("link", { name });
const loginButton = () => button(m.wallet_login_passkey());

/** Once the nonce is there. */
async function logIn() {
  await expect.element(loginButton()).toBeEnabled();
  await loginButton().click();
}

const nonces = () => api.sent("POST /accounts/challenges").length;
const logins = () => api.sent("POST /accounts/session");

async function signCount() {
  const [credential] = await authenticator.credentials();
  return credential?.signCount;
}

const refetchSession = () =>
  queryClient.refetchQueries({ queryKey: STUDENT_SESSION_KEY });

describe("StudentGate with a session", () => {
  it("goes straight in, with no prompt and no nonce", async () => {
    await register();
    api.session = STUDENT;
    const before = await signCount();

    await open();

    await expect.element(inside()).toBeVisible();
    expect(nonces()).toBe(0);
    expect(await signCount()).toBe(before);
  });

  it("shows an error, not the login, when it can't be checked", async () => {
    api.failures["GET /accounts/session"] = [
      { status: 503, error: "unavailable" },
    ];
    await open();

    await expect
      .element(page.getByRole("heading", { name: m.wallet_load_error_title() }))
      .toBeVisible();
    await expect.element(loginButton()).not.toBeInTheDocument();
  });

  it("keeps the student in when checking again fails", async () => {
    api.session = STUDENT;
    await open();
    await expect.element(inside()).toBeVisible();

    api.failures["GET /accounts/session"] = ["network"];
    await refetchSession();

    expect(queryClient.getQueryState(STUDENT_SESSION_KEY)?.status).toBe(
      "error",
    );
    await expect.element(inside()).toBeVisible();
  });

  it("shows the login once the session has ended", async () => {
    api.session = STUDENT;
    await open();
    await expect.element(inside()).toBeVisible();

    api.session = null;
    await refetchSession();

    await expect.element(loginButton()).toBeVisible();
  });
});

describe("StudentGate without a session", () => {
  it("logs in with one tap and nothing typed", async () => {
    await register();
    await open();
    await expect.element(loginButton()).toBeEnabled();
    expect(nonces()).toBe(1);
    await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();

    await logIn();

    await expect.element(inside()).toBeVisible();
    expect(nonces()).toBe(1);
    const { nonce, assertion } = loginBody.parse(logins()[0]?.body);
    const clientData: unknown = JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(fromBase64Url(assertion.clientDataJson)),
      ),
    );
    expect(clientData).toMatchObject({
      challenge: toBase64Url(
        new TextEncoder().encode(`uallet:login:v1:${nonce}`),
      ),
    });
  });

  it("sends one login for two taps in a row", async () => {
    await register();
    await open();
    await expect.element(loginButton()).toBeEnabled();

    const element = loginButton().element();
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    element.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    await expect.element(inside()).toBeVisible();
    expect(logins()).toHaveLength(1);
  });

  it.each([
    [
      "an unavailable chain",
      { status: 503, error: "rpc_unavailable" },
      m.wallet_request_failed(),
    ],
    ["no answer", "network", m.wallet_request_offline()],
    [
      "too many logins",
      { status: 429, error: "rate_limited", retryAfter: 45 },
      m.wallet_rate_limited_for({ time: "45 seconds" }),
    ],
  ] as const)(
    "sends the same signature again after %s",
    async (_name, failure, text) => {
      await register();
      api.failures["POST /accounts/session"] = [failure];
      await open();
      await logIn();

      await expect.element(page.getByRole("alert")).toHaveTextContent(text);
      const before = await signCount();
      await button(m.retry()).click();

      await expect.element(inside()).toBeVisible();
      const [first, second] = logins();
      expect(second?.body).toEqual(first?.body);
      expect(await signCount()).toBe(before);
      expect(nonces()).toBe(1);
    },
  );

  it("asks for another nonce once this one has expired", async () => {
    await register();
    await open();
    await expect.element(loginButton()).toBeEnabled();
    api.nonces.clear();
    await loginButton().click();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_login_expired());
    await logIn();

    await expect.element(inside()).toBeVisible();
    expect(nonces()).toBe(2);
    const [first, second] = logins();
    expect(second?.body).not.toEqual(first?.body);
  });

  it("says a replaced passkey no longer opens the wallet", async () => {
    const replaced = await createPasskey(STUDENT.email);
    // Another device: its passkey has an account, whose wallet has another key.
    await authenticator.remove();
    await authenticator.add();
    api.register(await createPasskey(STUDENT.email), replaced.publicKey);
    await open();
    await logIn();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_login_replaced_passkey());
    await expect.element(loginButton()).toBeEnabled();
    expect(nonces()).toBe(2);
  });

  it("offers the other ways in for a passkey of no account", async () => {
    await createPasskey(STUDENT.email);
    await open();
    await logIn();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_login_unknown_passkey());
    await button(m.wallet_login_options_link()).click();
    await expect
      .element(page.getByRole("heading", { name: m.wallet_options_title() }))
      .toHaveFocus();
  });

  it("leads who has no wallet to finishing the sign-up", async () => {
    await register();
    api.noWallet = true;
    await open();
    await logIn();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_login_no_wallet());
    await button(m.wallet_sign_up_link()).click();
    await expect.element(page.getByText("Sign-up page")).toBeVisible();
  });

  it("takes a closed prompt as a choice, not an error", async () => {
    await register();
    await authenticator.setVerified(false);
    await open();
    await logIn();

    await expect
      .element(page.getByText(m.wallet_login_cancelled()))
      .toBeVisible();
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
    await authenticator.setVerified(true);
    await logIn();
    await expect.element(inside()).toBeVisible();
  });

  it("says the same without a passkey on the device", async () => {
    await open();
    await logIn();

    await expect
      .element(page.getByText(m.wallet_login_cancelled()))
      .toBeVisible();
    expect(logins()).toHaveLength(0);
  });

  it("never signs a malformed nonce", async () => {
    await register();
    api.nonce = "not-32-bytes";
    const before = await signCount();
    await open();
    await logIn();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_request_failed());
    expect(await signCount()).toBe(before);
    expect(logins()).toHaveLength(0);
  });

  it("offers to ask again for a nonce it couldn't get", async () => {
    await register();
    api.failures["POST /accounts/challenges"] = ["network"];
    await open();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_request_offline());
    await button(m.retry()).click();
    await logIn();

    await expect.element(inside()).toBeVisible();
  });

  it("says so on a browser without passkeys, asking for no nonce", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    await open();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_login_unsupported());
    await expect.element(loginButton()).not.toBeInTheDocument();
    expect(nonces()).toBe(0);
  });

  it("shows the options in place, and goes back", async () => {
    await open();
    await button(m.wallet_login_options_link()).click();

    await expect
      .element(page.getByText(m.wallet_options_new_phone()))
      .toBeVisible();
    await expect
      .element(page.getByText(m.wallet_options_new_phone_text()))
      .toBeVisible();
    await expect
      .element(page.getByText(m.wallet_options_lost_phone()))
      .toBeVisible();
    await expect
      .element(page.getByText(m.wallet_options_lost_phone_text()))
      .toBeVisible();
    await button(m.wallet_back()).click();
    await expect.element(loginButton()).toBeVisible();

    await button(m.wallet_login_options_link()).click();
    await link(m.wallet_options_sign_up()).click();
    await expect.element(page.getByText("Sign-up page")).toBeVisible();
  });
});
