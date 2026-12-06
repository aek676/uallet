import { createClient } from "@solana/kit";
import { ClientProvider } from "@solana/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "vitest-browser-react";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";

import {
  type ReportOutcome,
  reportPaymentUntilAgreed,
} from "#/features/charge/api/report-payment-until-agreed";
import { useChargePayment } from "#/features/charge/hooks/use-charge-payment";
import {
  createCharge,
  createPayment,
} from "#/features/charge/testing/charge-fixtures";
import type { createRpcPaymentSource } from "#/features/charge/utils/rpc-payment-source";
import {
  type DetectedPayment,
  type PaymentSource,
  waitForPayment,
} from "#/features/charge/utils/wait-for-payment";
import type { useMerchantApi } from "#/hooks/use-merchant-access";
import { chargeTimings } from "#/stores/charge-timings";

vi.mock(import("#/features/charge/utils/wait-for-payment"), () => ({
  waitForPayment: vi.fn<typeof waitForPayment>(),
}));
vi.mock(import("#/features/charge/api/report-payment-until-agreed"), () => ({
  reportPaymentUntilAgreed: vi.fn<typeof reportPaymentUntilAgreed>(),
}));
vi.mock(import("#/features/charge/utils/rpc-payment-source"), () => ({
  createRpcPaymentSource: vi.fn<typeof createRpcPaymentSource>(() => SOURCE),
}));
vi.mock(import("#/hooks/use-merchant-access"), () => ({
  useMerchantApi: vi.fn<typeof useMerchantApi>(() => API),
}));

const CHARGE = createCharge();
const PAYMENT_A = createPayment(1);
const PAYMENT_B = createPayment(2);

const unused = () => Promise.reject(new Error("The watcher is mocked"));
const SOURCE: PaymentSource = {
  watch: unused,
  getEarlier: unused,
  getTransaction: unused,
};

const API = createApiSessions({
  baseUrl: "https://api.test",
  kind: "merchant",
}).apiClient({
  address: CHARGE.request.recipient,
  identity: { getIdToken: () => Promise.resolve("id-token") },
});

const CLIENT = createClient();

function Providers({ children }: { children: ReactNode }) {
  return <ClientProvider client={CLIENT}>{children}</ClientProvider>;
}

const waits: PromiseWithResolvers<DetectedPayment>[] = [];
const reports: PromiseWithResolvers<ReportOutcome>[] = [];

beforeEach(() => {
  chargeTimings.clear();
  waits.length = 0;
  reports.length = 0;
  vi.mocked(waitForPayment)
    .mockReset()
    .mockImplementation(() => {
      const wait = Promise.withResolvers<DetectedPayment>();
      waits.push(wait);
      return wait.promise;
    });
  vi.mocked(reportPaymentUntilAgreed)
    .mockReset()
    .mockImplementation(() => {
      const report = Promise.withResolvers<ReportOutcome>();
      reports.push(report);
      return report.promise;
    });
});

async function nth<T>(calls: readonly T[], index: number): Promise<T> {
  await vi.waitFor(() => expect(calls.length).toBeGreaterThan(index));
  const call = calls.at(index);
  if (call === undefined) throw new Error(`There is no call ${index}`);
  return call;
}

function ignoredSignatures(index: number) {
  return vi.mocked(waitForPayment).mock.calls.at(index)?.[3].ignoredSignatures;
}

async function mountWithFirstPaymentChecking() {
  const screen = await renderHook(() => useChargePayment(CHARGE), {
    wrapper: Providers,
  });
  (await nth(waits, 0)).resolve(PAYMENT_A);
  await expect.poll(() => screen.result.current.state.status).toBe("checking");
  return screen;
}

describe("useChargePayment", () => {
  it("goes back to waiting and ignores a payment the API refuses", async () => {
    const { result } = await mountWithFirstPaymentChecking();
    expect(reportPaymentUntilAgreed).toHaveBeenCalledOnce();
    const [api, reference, signature] =
      vi.mocked(reportPaymentUntilAgreed).mock.calls.at(0) ?? [];
    expect(api).toBe(API);
    expect(reference).toBe(CHARGE.reference);
    expect(signature).toBe(PAYMENT_A.signature);

    (await nth(reports, 0)).resolve("rejected");

    await expect.poll(() => result.current.state.status).toBe("waiting");
    await nth(waits, 1);
    expect(waitForPayment).toHaveBeenCalledTimes(2);
    expect(waitForPayment).toHaveBeenLastCalledWith(
      SOURCE,
      CHARGE.request,
      PAYMENT_TOKEN,
      expect.anything(),
    );
    expect(ignoredSignatures(1)?.has(PAYMENT_A.signature)).toBe(true);
    expect(chargeTimings.getSnapshot()).toEqual([]);
  });

  it("shows the next payment as paid after a refusal", async () => {
    const { result } = await mountWithFirstPaymentChecking();
    (await nth(reports, 0)).resolve("rejected");
    (await nth(waits, 1)).resolve(PAYMENT_B);
    (await nth(reports, 1)).resolve("agreed");

    await expect
      .poll(() => result.current.state)
      .toEqual({ status: "paid", payment: PAYMENT_B });
    expect(chargeTimings.getSnapshot()).toEqual([
      {
        signature: PAYMENT_B.signature,
        via: "notification",
        noticedAt: PAYMENT_B.noticedAt,
        validateMs: PAYMENT_B.detectedAt - PAYMENT_B.noticedAt,
      },
    ]);
  });

  it("ignores a payment the API credited another signature for", async () => {
    const { result } = await mountWithFirstPaymentChecking();

    (await nth(reports, 0)).resolve("paid-by-another");

    await expect.poll(() => result.current.state.status).toBe("waiting");
    await nth(waits, 1);
    expect(ignoredSignatures(1)?.has(PAYMENT_A.signature)).toBe(true);
    expect(chargeTimings.getSnapshot()).toEqual([]);
  });

  it("keeps the refused signatures when listening again", async () => {
    const { result } = await mountWithFirstPaymentChecking();
    (await nth(reports, 0)).resolve("rejected");
    (await nth(waits, 1)).reject(new Error("connection lost"));
    await expect.poll(() => result.current.state.status).toBe("error");

    result.current.retry();

    await nth(waits, 2);
    expect(ignoredSignatures(2)?.has(PAYMENT_A.signature)).toBe(true);
  });

  it("is not checking after retry when the failed watcher left a candidate pending", async () => {
    const screen = await renderHook(() => useChargePayment(CHARGE), {
      wrapper: Providers,
    });
    // The first watcher was checking a candidate when its look-backs kept
    // failing: it aborts without reporting the end of the check.
    const first = await nth(waits, 0);
    vi.mocked(waitForPayment).mock.calls.at(0)?.[3].onChecking?.(true);
    await expect
      .poll(() => screen.result.current.state.status)
      .toBe("checking");
    first.reject(new Error("look-back failed"));
    await expect.poll(() => screen.result.current.state.status).toBe("error");

    screen.result.current.retry();

    await nth(waits, 1);
    await expect.poll(() => screen.result.current.state.status).toBe("waiting");
  });

  it("shows paid when the API doesn't answer", async () => {
    const { result } = await mountWithFirstPaymentChecking();

    (await nth(reports, 0)).resolve("unanswered");

    await expect
      .poll(() => result.current.state)
      .toEqual({ status: "paid", payment: PAYMENT_A });
    expect(waitForPayment).toHaveBeenCalledTimes(1);
  });
});
