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

import { SignUp } from "#/features/sign-up/components/sign-up";
import { CODE, fakeApi, WALLET } from "#/features/sign-up/testing/fake-api";
import { SIGN_UP_DRAFT_KEY } from "#/features/sign-up/utils/sign-up-draft";
import { queryConfig } from "#/lib/query-client";
import { m } from "#/paraglide/messages.js";
import { authenticator } from "#/testing/authenticator";

const EMAIL = "ana@inlumine.ual.es";

let api: ReturnType<typeof fakeApi>;
/** Tries to go home, as the back button would. */
let leave: () => Promise<void>;
let onCreated = vi.fn<() => void>();

beforeEach(async () => {
  sessionStorage.clear();
  api = fakeApi();
  onCreated = vi.fn<() => void>();
  await authenticator.add();
});

afterEach(async () => {
  await authenticator.remove();
  vi.unstubAllGlobals();
});

/** Each call is a fresh page load: only `sessionStorage` survives. */
async function open() {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/",
        component: () => "Home",
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/sign-up",
        component: () => <SignUp onCreated={onCreated} />,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/sign-up"] }),
  });
  leave = () => router.navigate({ to: "/" });
  const queryClient = new QueryClient({ defaultOptions: queryConfig });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
const button = (name: string) => page.getByRole("button", { name });
const heading = (name: string) => page.getByRole("heading", { level: 1, name });
const codeField = () =>
  page.getByRole("textbox", { name: m.wallet_sign_up_code_label() });

async function sendCode() {
  await page
    .getByRole("textbox", { name: m.wallet_login_email_label() })
    .fill(EMAIL);
  await button(m.wallet_sign_up_send_code()).click();
  await expect.element(codeField()).toHaveFocus();
}

async function typeCode() {
  await codeField().fill(CODE);
}

async function toPasskey() {
  await sendCode();
  await typeCode();
  await expect.element(heading(m.wallet_sign_up_passkey_title())).toHaveFocus();
}

async function toActivate() {
  await toPasskey();
  await button(m.wallet_sign_up_create_passkey()).click();
  await expect
    .element(heading(m.wallet_sign_up_activate_title()))
    .toHaveFocus();
}

const activate = () => button(m.wallet_sign_up_activate()).click();

async function expectReady() {
  await expect.element(heading(m.wallet_sign_up_ready_title())).toBeVisible();
  await expect.element(page.getByText(WALLET)).toBeVisible();
  expect(onCreated).toHaveBeenCalledOnce();
  expect(sessionStorage.getItem(SIGN_UP_DRAFT_KEY)).toBeNull();
}

/** Reloads, and gets back to the wallet's step with a new code. */
async function reloadAndCheckAgain(screen: Awaited<ReturnType<typeof open>>) {
  await screen.unmount();
  const next = await open();
  await expect
    .element(page.getByText(m.wallet_sign_up_check_again(), { exact: false }))
    .toBeVisible();
  await button(m.wallet_sign_up_send_new_code()).click();
  await typeCode();
  return next;
}

describe("SignUp", () => {
  it("creates a wallet with a passkey", async () => {
    await open();
    await toActivate();
    await activate();

    await expectReady();
    expect(await authenticator.credentials()).toHaveLength(1);
    expect(api.requests[0]?.body).toEqual({ email: EMAIL, locale: "en" });
  });

  it("asks for a university email", async () => {
    await open();
    await page
      .getByRole("textbox", { name: m.wallet_login_email_label() })
      .fill("ana@gmail.com");
    await button(m.wallet_sign_up_send_code()).click();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        m.wallet_email_not_university({ domain: "inlumine.ual.es" }),
      );
    expect(api.requests).toHaveLength(0);
  });

  it("takes another code after a wrong one, pasted with a space", async () => {
    await open();
    await sendCode();
    await codeField().fill("000000");
    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_sign_up_wrong_code());
    await expect.element(codeField()).toHaveValue("");

    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "123 456");
    codeField()
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData, bubbles: true }),
      );

    await expect
      .element(heading(m.wallet_sign_up_passkey_title()))
      .toBeVisible();
  });

  it("goes back from the code to change the email", async () => {
    await open();
    await sendCode();
    await button(m.wallet_back()).click();

    await expect.element(heading(m.wallet_sign_up_email_title())).toBeVisible();
    // Within the minute the code already sent still works: no second request.
    await sendCode();
    expect(api.codesSent()).toBe(1);
    await button(m.wallet_sign_up_change_email()).click();
    await expect.element(heading(m.wallet_sign_up_email_title())).toBeVisible();
  });

  it("says an email has a wallet before creating any passkey", async () => {
    api.exists = true;
    await open();
    await sendCode();
    await typeCode();

    await expect
      .element(heading(m.wallet_sign_up_exists_title()))
      .toBeVisible();
    expect(await authenticator.credentials()).toHaveLength(0);
    expect(sessionStorage.getItem(SIGN_UP_DRAFT_KEY)).toBeNull();
    expect(onCreated).not.toHaveBeenCalled();
    // Home is behind the login gate, which shows the login.
    await page.getByRole("button", { name: m.wallet_sign_up_log_in() }).click();
    await expect.element(page.getByText("Home")).toBeVisible();
  });

  it("sends the same body again after a lost answer", async () => {
    api.loseAnswer = true;
    await open();
    await toActivate();
    await activate();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_request_offline());
    const [credential] = await authenticator.credentials();
    await button(m.retry()).click();

    await expectReady();
    const [first, second] = api.bodies();
    expect(second?.body).toEqual(first?.body);
    // Neither another passkey nor another signature.
    expect(await authenticator.credentials()).toMatchObject([
      { signCount: credential?.signCount },
    ]);
  });

  it.each(["not_confirmed", "rpc_unavailable", "sponsor_unavailable"])(
    "retries the same body after %s",
    async (error) => {
      api.failures["POST /accounts/wallet"] = [{ status: 503, error }];
      await open();
      await toActivate();
      await activate();
      await button(m.retry()).click();

      await expectReady();
      const [first, second] = api.bodies();
      expect(second?.body).toEqual(first?.body);
    },
  );

  it("signs an expired signature again with the same passkey", async () => {
    api.delaySlots = 3_000n;
    await open();
    await toActivate();
    await activate();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_sign_up_sign_again());
    api.delaySlots = 10n;
    await activate();

    await expectReady();
    const [first, second] = api.bodies();
    expect(second?.body).not.toEqual(first?.body);
    expect(await authenticator.credentials()).toHaveLength(1);
  });

  it("creates another passkey only when the API refuses the first", async () => {
    api.failures["POST /accounts/wallet"] = [
      { status: 409, error: "passkey_in_use" },
    ];
    await open();
    await toActivate();
    await activate();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(m.wallet_sign_up_new_passkey());
    await button(m.wallet_sign_up_create_passkey()).click();
    await activate();

    await expectReady();
    expect(await authenticator.credentials()).toHaveLength(2);
  });

  it("lets a closed prompt be tried again", async () => {
    await open();
    await toPasskey();
    await authenticator.setVerified(false);
    await button(m.wallet_sign_up_create_passkey()).click();

    await expect
      .element(page.getByText(m.wallet_passkey_cancelled()))
      .toBeVisible();
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
    await authenticator.setVerified(true);
    await button(m.wallet_sign_up_create_passkey()).click();

    await authenticator.setVerified(false);
    await activate();
    await expect
      .element(page.getByText(m.wallet_passkey_cancelled()))
      .toBeVisible();
    await authenticator.setVerified(true);
    await activate();

    await expectReady();
    expect(await authenticator.credentials()).toHaveLength(1);
  });

  it("asks for another code when the proof expires, keeping the passkey", async () => {
    api.failures["POST /accounts/wallet"] = [
      { status: 401, error: "invalid_proof" },
    ];
    await open();
    await toActivate();
    await activate();

    await expect
      .element(
        page.getByText(m.wallet_sign_up_proof_expired(), { exact: false }),
      )
      .toBeVisible();
    await button(m.wallet_sign_up_send_new_code()).click();
    await typeCode();
    await activate();

    await expectReady();
    expect(await authenticator.credentials()).toHaveLength(1);
  });

  it("comes back to tomorrow after the daily limit", async () => {
    api.failures["POST /accounts/wallet"] = [
      { status: 429, error: "daily_limit_reached" },
    ];
    await open();
    await toActivate();
    await activate();

    await expect
      .element(heading(m.wallet_sign_up_daily_limit_title()))
      .toBeVisible();
  });

  it("shows progress and blocks a second tap while it creates", async () => {
    const { promise, resolve } = Promise.withResolvers<void>();
    api.hold = promise;
    await open();
    await toActivate();
    await activate();

    await expect
      .element(page.getByText(m.wallet_sign_up_creating_hint()))
      .toBeVisible();
    await expect.element(button(m.wallet_sign_up_creating())).toBeDisabled();
    // The blocker is registered in an effect, just after the progress shows.
    await pause();
    void leave();
    // A navigation that wasn't blocked would show by now.
    await pause();
    await expect
      .element(heading(m.wallet_sign_up_activate_title()))
      .toBeVisible();
    await expect.element(page.getByText("Home")).not.toBeInTheDocument();
    resolve();
    await expectReady();
    await leave();
    await expect.element(page.getByText("Home")).toBeVisible();
  });
});

describe("SignUp after a reload", () => {
  it("still takes the code that was sent", async () => {
    const screen = await open();
    await sendCode();
    await screen.unmount();
    await open();

    await expect.element(page.getByText(EMAIL)).toBeVisible();
    await typeCode();
    await expect
      .element(heading(m.wallet_sign_up_passkey_title()))
      .toBeVisible();
    expect(api.codesSent()).toBe(1);
  });

  it("asks for another code once past it", async () => {
    const screen = await open();
    await toPasskey();
    await reloadAndCheckAgain(screen);

    await expect
      .element(heading(m.wallet_sign_up_passkey_title()))
      .toBeVisible();
  });

  it("uses the passkey already created", async () => {
    const screen = await open();
    await toActivate();
    expect(sessionStorage.getItem(SIGN_UP_DRAFT_KEY)).not.toContain("proof");
    await reloadAndCheckAgain(screen);
    await activate();

    await expectReady();
    expect(await authenticator.credentials()).toHaveLength(1);
  });

  it("finds the wallet that landed while its answer was lost", async () => {
    api.loseAnswer = true;
    const screen = await open();
    await toActivate();
    await activate();
    await expect.element(button(m.retry())).toBeVisible();
    await reloadAndCheckAgain(screen);

    await expect
      .element(heading(m.wallet_sign_up_exists_title()))
      .toBeVisible();
    expect(await authenticator.credentials()).toHaveLength(1);
  });

  it("starts over once the wallet is ready", async () => {
    const screen = await open();
    await toActivate();
    await activate();
    await expectReady();
    await screen.unmount();
    await open();

    await expect.element(heading(m.wallet_sign_up_email_title())).toBeVisible();
  });
});
