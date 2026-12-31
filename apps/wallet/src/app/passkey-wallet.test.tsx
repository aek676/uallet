import { address, createNoopSigner } from "@solana/kit";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import type { EmbeddedWallet } from "@repo/embedded-wallet/types";

import { AppProvider } from "#/app/provider";
import { routeTree } from "#/app/route-tree.gen";
import { fakeLoginApi, STUDENT } from "#/features/auth/testing/fake-api";
import { CODE, fakeApi } from "#/features/sign-up/testing/fake-api";
import { m } from "#/paraglide/messages.js";
import { authenticator } from "#/testing/authenticator";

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
  const { EmbeddedWalletContextProvider } =
    await import("@repo/embedded-wallet/react");
  const account = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
  const wallet: EmbeddedWallet = {
    session: {
      status: "logged-in",
      user: { email: "ana@inlumine.ual.es" },
      address: account,
      signer: createNoopSigner(account),
      identity: { getIdToken: () => Promise.resolve("id-token") },
    },
    login: () => Promise.resolve(true),
    logout: () => Promise.resolve(),
  };
  return {
    EmbeddedWalletProvider: ({ children }: { children: ReactNode }) => (
      <EmbeddedWalletContextProvider value={wallet}>
        {children}
      </EmbeddedWalletContextProvider>
    ),
  };
});

/** The camera, which a test never gets. */
let getUserMedia = vi.spyOn(navigator.mediaDevices, "getUserMedia");

beforeEach(async () => {
  flag.passkeyWallet = true;
  sessionStorage.clear();
  getUserMedia = vi
    .spyOn(navigator.mediaDevices, "getUserMedia")
    .mockRejectedValue(new DOMException("No", "NotAllowedError"));
  await authenticator.add();
});

afterEach(async () => {
  await authenticator.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open(path: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await render(
    <AppProvider>
      <RouterProvider router={router} />
    </AppProvider>,
  );
}

/** A logged-in student of the passkey wallet. */
async function openAsStudent(path: string) {
  const api = fakeLoginApi();
  api.session = STUDENT;
  await open(path);
  return api;
}

const button = (name: string) => page.getByRole("button", { name });
const link = (name: string) => page.getByRole("link", { name, exact: true });
const heading = (name: string) => page.getByRole("heading", { name });
const nav = () =>
  page
    .getByRole("navigation", { name: m.wallet_nav_label() })
    .getByRole("link");

describe("the passkey wallet, which can't pay yet", () => {
  it("shows no way to pay on Home nor in the tabs", async () => {
    await openAsStudent("/");

    await expect.element(page.getByText(STUDENT.email)).toBeVisible();
    await expect.element(nav().nth(2)).toBeVisible();
    expect(nav().elements()).toHaveLength(3);
    await expect.element(link(m.wallet_nav_pay())).not.toBeInTheDocument();
    await expect
      .element(button(m.wallet_pay_scan_qr()))
      .not.toBeInTheDocument();
    await expect
      .element(button(m.wallet_pay_paste_link()))
      .not.toBeInTheDocument();
  });

  it.each(["/scan", "/pay?link=solana%3Ahttps%3A%2F%2Fexample.test"])(
    "says so on %s, without asking for the camera",
    async (path) => {
      await openAsStudent(path);

      await expect
        .element(heading(m.wallet_pay_unavailable_title()))
        .toBeVisible();
      expect(getUserMedia).not.toHaveBeenCalled();
    },
  );

  it("shows the login after logging out", async () => {
    const api = await openAsStudent("/profile");

    await button(m.log_out()).click();

    await expect.element(button(m.wallet_login_passkey())).toBeEnabled();
    expect(api.sent("DELETE /accounts/session")).toHaveLength(1);
    // Logged out by the answer, not by asking again.
    expect(api.sent("GET /accounts/session")).toHaveLength(1);
  });

  it("keeps the student in when logging out fails", async () => {
    const api = await openAsStudent("/profile");
    api.failures["DELETE /accounts/session"] = ["network"];

    await button(m.log_out()).click();

    await expect.element(page.getByText(m.log_out_failed())).toBeVisible();
    await expect.element(button(m.log_out())).toBeEnabled();
  });

  it("lands inside after signing up", async () => {
    fakeApi();
    await open("/");
    // The gate has seen that there's no session.
    await button(m.wallet_sign_up_link()).click();
    await page
      .getByRole("textbox", { name: m.wallet_login_email_label() })
      .fill("ana@inlumine.ual.es");
    await button(m.wallet_sign_up_send_code()).click();
    await page
      .getByRole("textbox", { name: m.wallet_sign_up_code_label() })
      .fill(CODE);
    await button(m.wallet_sign_up_create_passkey()).click();
    await button(m.wallet_sign_up_activate()).click();
    await button(m.wallet_go_home()).click();

    await expect.element(nav().first()).toBeVisible();
    await expect.element(page.getByText("ana@inlumine.ual.es")).toBeVisible();
  });
});

describe("the embedded wallet, which pays", () => {
  beforeEach(() => {
    flag.passkeyWallet = false;
    fakeLoginApi();
  });

  it("shows the ways to pay on Home and in the tabs", async () => {
    await open("/");

    await expect.element(button(m.wallet_pay_scan_qr())).toBeVisible();
    await expect.element(link(m.wallet_nav_pay())).toBeVisible();
    expect(nav().elements()).toHaveLength(4);
  });

  it("asks for the camera on /scan", async () => {
    await open("/scan");

    await expect.poll(() => getUserMedia).toHaveBeenCalled();
  });

  it("opens /pay", async () => {
    await open("/pay");

    await expect.element(heading(m.wallet_cannot_pay_title())).toBeVisible();
  });
});
