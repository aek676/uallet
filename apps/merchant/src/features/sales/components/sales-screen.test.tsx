import { address } from "@solana/kit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";

import type { StoredCharge } from "#/api/charge-schemas";
import { SalesScreen } from "#/features/sales/components/sales-screen";
import { useMerchantApi } from "#/hooks/use-merchant-access";
import { queryConfig } from "#/lib/query-client";
import { m } from "#/paraglide/messages.js";

const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");

vi.mock(import("#/hooks/use-merchant-access"), () => ({
  useMerchant: () => ({ address: MERCHANT, name: "Cafetería Central" }),
  useMerchantApi: vi.fn<typeof useMerchantApi>(),
}));

function record(overrides: Partial<StoredCharge> = {}): StoredCharge {
  const reference = createReference();
  return {
    reference,
    amount: "3500000",
    mint: PAYMENT_TOKEN.mint,
    concept: "Coffee and toast",
    status: "paid",
    createdAt: new Date().toISOString(),
    expiresAt: new Date().toISOString(),
    link: `solana:https%3A%2F%2Fapi.test%2Fpay%2F${reference}`,
    ...overrides,
  };
}

const COFFEE = record();
const BLANK: StoredCharge = record({ amount: "1400000", status: "expired" });
delete BLANK.concept;
const WATER = record({ concept: "Bottled water", status: "cancelled" });

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/** The API's answers, by path, or promises of them; `null` fails the request. */
let answers: (url: URL) => unknown;

beforeEach(() => {
  answers = (url) => {
    if (url.pathname === "/charges/totals") {
      return { received: "10000000", payments: 4 };
    }
    return url.searchParams.has("before")
      ? { charges: [WATER] }
      : { charges: [COFFEE, BLANK], next: BLANK.reference };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(new Request(input, init).url);
      if (url.pathname === "/auth/merchant-session") {
        return json({
          token: "session-token",
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        });
      }
      const body = await answers(url);
      return body === null
        ? json({ error: "rpc_unavailable" }, 503)
        : json(body);
    }),
  );
  const { apiClient } = createApiSessions({
    baseUrl: "https://api.test",
    kind: "merchant",
  });
  const api = apiClient({
    address: MERCHANT,
    identity: { getIdToken: () => Promise.resolve("id-token") },
  });
  vi.mocked(useMerchantApi).mockReturnValue(api);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderInRouter(ui: ReactNode, queryClient: QueryClient) {
  const root = createRootRoute({ component: () => ui });
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

function renderSales(
  queryClient = new QueryClient({ defaultOptions: queryConfig }),
) {
  const onPeriodChange = vi.fn<(period: string) => void>();
  const onStatusChange = vi.fn<(status: string | undefined) => void>();
  return {
    onPeriodChange,
    onStatusChange,
    screen: renderInRouter(
      <SalesScreen
        period="today"
        status={undefined}
        onPeriodChange={onPeriodChange}
        onStatusChange={onStatusChange}
      />,
      queryClient,
    ),
  };
}

describe("SalesScreen", () => {
  it("lists the charges, each leading to its screen", async () => {
    const screen = await renderSales().screen;

    const coffee = screen.getByRole("row", { name: /Coffee and toast/ });
    await expect.element(coffee).toMatchTextContent(/€3\.50/);
    await expect.element(coffee).toMatchTextContent(/Paid/);
    await expect
      .element(coffee.getByRole("link", { name: "Coffee and toast" }))
      .toHaveAttribute("href", `/charges/${COFFEE.reference}`);
    const blank = screen.getByRole("row", {
      name: new RegExp(m.merchant_sales_no_concept()),
    });
    await expect.element(blank).toMatchTextContent(/Expired/);
  });

  it("shows the totals and their average", async () => {
    const screen = await renderSales().screen;

    await expect.element(screen.getByText("€10.00")).toBeVisible();
    await expect.element(screen.getByText("4", { exact: true })).toBeVisible();
    await expect.element(screen.getByText("€2.50")).toBeVisible();
    await expect
      .element(screen.getByText(m.merchant_sales_received_today()))
      .toBeVisible();
  });

  it("has no average without payments, and says there are no charges", async () => {
    answers = (url) =>
      url.pathname === "/charges/totals"
        ? { received: "0", payments: 0 }
        : { charges: [] };
    const screen = await renderSales().screen;

    await expect.element(screen.getByText("—")).toBeVisible();
    await expect
      .element(screen.getByText(m.merchant_sales_empty_title()))
      .toBeVisible();
  });

  it("appends the next page, and tries again when that fails", async () => {
    const page = answers;
    let failing = true;
    answers = (url) =>
      url.searchParams.has("before") && failing ? null : page(url);
    const screen = await renderSales().screen;
    const more = screen.getByRole("button", {
      name: m.merchant_sales_load_more(),
    });

    await more.click();
    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(new RegExp(m.merchant_sales_load_error()));
    await expect
      .element(screen.getByRole("link", { name: /Coffee and toast/ }))
      .toBeVisible();

    failing = false;
    await more.click();
    await expect
      .element(screen.getByRole("link", { name: /Bottled water/ }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Coffee and toast/ }))
      .toBeVisible();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
    await expect.element(more).not.toBeInTheDocument();
  });

  it("keeps the list for the next visit while it reads it again", async () => {
    const queryClient = new QueryClient({ defaultOptions: queryConfig });
    const visit = await renderSales(queryClient).screen;
    await expect
      .element(visit.getByRole("link", { name: /Coffee and toast/ }))
      .toBeVisible();
    await visit.unmount();

    const page = answers;
    const { promise, resolve } = Promise.withResolvers<unknown>();
    answers = (url) => (url.pathname === "/charges" ? promise : page(url));
    const screen = await renderSales(queryClient).screen;
    await expect
      .element(screen.getByRole("link", { name: /Coffee and toast/ }))
      .toBeVisible();

    resolve({ charges: [WATER] });
    await expect
      .element(screen.getByRole("link", { name: /Bottled water/ }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /Coffee and toast/ }))
      .not.toBeInTheDocument();
  });

  it("retries what failed", async () => {
    const page = answers;
    answers = () => null;
    const screen = await renderSales().screen;
    await expect
      .element(screen.getByRole("alert"))
      .toMatchTextContent(new RegExp(m.merchant_sales_load_error()));

    answers = page;
    await screen.getByRole("button", { name: m.retry() }).click();

    await expect
      .element(screen.getByRole("link", { name: /Coffee and toast/ }))
      .toBeVisible();
    await expect.element(screen.getByText("€10.00")).toBeVisible();
    await expect.element(screen.getByRole("alert")).not.toBeInTheDocument();
  });

  it("asks for another period or status, never for none", async () => {
    const { screen: rendered, onPeriodChange, onStatusChange } = renderSales();
    const screen = await rendered;
    const periods = screen.getByRole("group", {
      name: m.merchant_sales_period_label(),
    });
    const statuses = screen.getByRole("group", {
      name: m.merchant_sales_status_label(),
    });

    await periods
      .getByRole("button", { name: m.merchant_sales_period_today() })
      .click();
    await statuses
      .getByRole("button", { name: m.merchant_sales_status_all() })
      .click();
    expect(onPeriodChange).not.toHaveBeenCalled();
    expect(onStatusChange).not.toHaveBeenCalled();

    await periods
      .getByRole("button", { name: m.merchant_sales_period_week() })
      .click();
    await statuses
      .getByRole("button", { name: m.merchant_sales_status_expired() })
      .click();
    expect(onPeriodChange).toHaveBeenCalledWith("week");
    expect(onStatusChange).toHaveBeenCalledWith("expired");
  });
});
