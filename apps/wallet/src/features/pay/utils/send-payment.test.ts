import {
  type Address,
  address,
  assertIsTransactionWithinSizeLimit,
  blockhash,
  generateKeyPairSigner,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  type TransactionModifyingSigner,
  type TransactionPartialSigner,
  type TransactionSigner,
} from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import type { TransferRequest } from "@repo/payments/solana-pay";
import {
  buildPaymentTransaction,
  type PaymentTransaction,
} from "@repo/payments/transfer";

import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import {
  PaymentRequestError,
  PaymentSendError,
} from "#/features/pay/utils/payment-failure";
import {
  type PaymentTransactionResponse,
  UnexpectedPaymentTransactionError,
} from "#/features/pay/utils/payment-transaction";
import {
  requestPaymentTransaction,
  sendPayment,
  type SendPaymentInput,
} from "#/features/pay/utils/send-payment";

type SendAndConfirm = SendPaymentInput["sendAndConfirm"];

const MERCHANT = address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99");
/** The blockhash of the API's transaction. */
const LIFETIME = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 123_456_789n,
};
/** The latest blockhash, as the wallet reads it. */
const WALLET_LIFETIME = {
  blockhash: blockhash("4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM"),
  lastValidBlockHeight: 123_456_800n,
};

const payer = await generateKeyPairSigner();

const request: TransferRequest = {
  recipient: MERCHANT,
  amount: 1_200_000n,
  splToken: PAYMENT_TOKEN.mint,
  reference: [createReference()],
  label: "Cafetería Central",
};

const shortReference = createReference();
const shortCharge: TransferRequest = {
  ...request,
  reference: [shortReference],
};
const longLink: PaymentLink = { kind: "transaction-request", request };
const shortLink: PaymentLink = {
  kind: "charge-link",
  reference: shortReference,
};

/** What the API answers: the payment of `charge` by `account`. */
async function apiResponse(
  charge: TransferRequest = request,
  account: Address = payer.address,
): Promise<PaymentTransactionResponse> {
  const transaction = await buildPaymentTransaction({
    request: charge,
    payer: account,
    token: PAYMENT_TOKEN,
    lifetime: LIFETIME,
  });
  return { transaction: getBase64EncodedWireTransaction(transaction) };
}

/** Signs like Web3Auth's wallet, optionally swapping the transaction first. */
function modifyingSigner(
  swap?: (transaction: PaymentTransaction) => Promise<PaymentTransaction>,
): TransactionModifyingSigner {
  return {
    address: payer.address,
    modifyAndSignTransactions: (transactions) =>
      Promise.all(
        transactions.map(async (transaction) => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the wallet only gets payment transactions
          const input = transaction as PaymentTransaction;
          const toSign = swap ? await swap(input) : input;
          assertIsTransactionWithinSizeLimit(toSign);
          const [signatures] = await payer.signTransactions([toSign]);
          return {
            ...toSign,
            signatures: { ...toSign.signatures, ...signatures },
          };
        }),
      ),
  };
}

/** The payer, with a spy on its signing (Kit's signers are frozen). */
function spyingSigner() {
  return {
    address: payer.address,
    signTransactions: vi.fn<TransactionPartialSigner["signTransactions"]>(
      (transactions) => payer.signTransactions(transactions),
    ),
  } satisfies TransactionPartialSigner;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function session() {
  return json({
    token: "session-token",
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  });
}

function walletApi() {
  const { apiClient } = createApiSessions({
    baseUrl: "https://api.test",
    kind: "wallet",
  });
  return apiClient({
    address: payer.address,
    identity: { getIdToken: () => Promise.resolve("id-token") },
  });
}

/** An API that opens a wallet session and answers the payment route with `answer`. */
function apiWith(answer: () => Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const sent = new Request(input, init);
      if (new URL(sent.url).pathname === "/auth/session") {
        return Promise.resolve(session());
      }
      return Promise.resolve(answer());
    }),
  );
  return walletApi();
}

type SeenRequest = {
  method: string;
  path: string;
  query: URLSearchParams;
  authorization: string | null;
  body: unknown;
};

/** Like `apiWith`, also recording what reached the API. */
function recordingApi(answer: () => Response | Promise<Response>) {
  const seen: SeenRequest[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const sent = new Request(input, init);
      const url = new URL(sent.url);
      let body: unknown = null;
      if (sent.method !== "GET") body = await sent.clone().json();
      seen.push({
        method: sent.method,
        path: url.pathname,
        query: url.searchParams,
        authorization: sent.headers.get("authorization"),
        body,
      });
      if (url.pathname === "/auth/session") return session();
      return answer();
    }),
  );
  return { api: walletApi(), seen };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function pay({
  signer = payer,
  response = apiResponse(),
  lifetime = Promise.resolve(WALLET_LIFETIME),
  sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve()),
}: {
  signer?: TransactionSigner;
  response?: Promise<PaymentTransactionResponse>;
  lifetime?: Promise<typeof WALLET_LIFETIME>;
  sendAndConfirm?: SendAndConfirm;
} = {}) {
  const requestTransaction = vi.fn<SendPaymentInput["requestTransaction"]>(
    () => response,
  );
  return {
    requestTransaction,
    result: sendPayment({
      request,
      signer,
      requestTransaction,
      getLatestBlockhash: () => lifetime,
      sendAndConfirm,
    }),
  };
}

describe("sendPayment", () => {
  it("signs and sends the API's payment with the wallet's latest blockhash", async () => {
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const { requestTransaction, result } = pay({ sendAndConfirm });
    const signature = await result;

    expect(requestTransaction).toHaveBeenCalledWith(request);
    const [sentTransaction] = sendAndConfirm.mock.calls[0] ?? [];
    const expected = await buildPaymentTransaction({
      request,
      payer: payer.address,
      token: PAYMENT_TOKEN,
      lifetime: WALLET_LIFETIME,
    });
    expect(sentTransaction?.messageBytes).toEqual(expected.messageBytes);
    expect(sentTransaction?.lifetimeConstraint).toEqual(WALLET_LIFETIME);
    expect(
      sentTransaction && getSignatureFromTransaction(sentTransaction),
    ).toBe(signature);
  });

  it("works with a wallet that signs through modifyAndSignTransactions", async () => {
    const { result } = pay({ signer: modifyingSigner() });

    await expect(result).resolves.toEqual(expect.any(String));
  });

  it.each([
    ["another amount", apiResponse({ ...request, amount: 120_000_000n })],
    [
      "another recipient",
      apiResponse({ ...request, recipient: createReference() }),
    ],
    [
      "another reference",
      apiResponse({ ...request, reference: [createReference()] }),
    ],
    ["another payer", apiResponse(request, createReference())],
  ])("never signs a transaction for %s", async (_, response) => {
    const signer = spyingSigner();
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const { result } = pay({ signer, response, sendAndConfirm });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
    expect(signer.signTransactions).not.toHaveBeenCalled();
    expect(sendAndConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ["isn't base64", { transaction: "not a transaction!" }],
    ["isn't a transaction", { transaction: "AAAA" }],
  ])("rejects an answer that %s", async (_, response) => {
    const { result } = pay({ response: Promise.resolve(response) });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
  });

  it("never sends a transaction the wallet changed while signing", async () => {
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const signer = modifyingSigner(() =>
      buildPaymentTransaction({
        request: { ...request, amount: 120_000_000n },
        payer: payer.address,
        token: PAYMENT_TOKEN,
        lifetime: LIFETIME,
      }),
    );
    const { result } = pay({ signer, sendAndConfirm });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
    expect(sendAndConfirm).not.toHaveBeenCalled();
  });

  it("passes on the API's error, before signing anything", async () => {
    const failure = new Error("503");
    const { result } = pay({ response: Promise.reject(failure) });

    await expect(result).rejects.toBe(failure);
  });

  it("signs nothing if it can't read the latest blockhash", async () => {
    const signer = spyingSigner();
    const failure = new Error("fetch failed");
    const { result } = pay({ signer, lifetime: Promise.reject(failure) });

    await expect(result).rejects.toBe(failure);
    expect(signer.signTransactions).not.toHaveBeenCalled();
  });

  it("wraps a failure to send in PaymentSendError, with the signature", async () => {
    const cause = new Error("fetch failed");
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.reject(cause));
    const { result } = pay({ sendAndConfirm });

    const error = await result.catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaymentSendError);
    const [sentTransaction] = sendAndConfirm.mock.calls[0] ?? [];
    expect(error).toMatchObject({
      cause,
      signature:
        sentTransaction && getSignatureFromTransaction(sentTransaction),
    });
  });
});

describe("requestPaymentTransaction", () => {
  it("posts a short link's reference, with the session", async () => {
    const { api, seen } = recordingApi(async () =>
      json(await apiResponse(shortCharge)),
    );

    await requestPaymentTransaction(api, shortLink, payer.address);

    expect(seen.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /auth/session",
      `POST /pay/${shortReference}`,
    ]);
    expect(seen[1]).toMatchObject({
      authorization: "Bearer session-token",
      body: { account: payer.address },
    });
  });

  it("posts a long link as the charge's query", async () => {
    const { api, seen } = recordingApi(async () =>
      json(await apiResponse(request)),
    );

    await requestPaymentTransaction(api, longLink, payer.address);

    const post = seen[1];
    expect(`${post?.method} ${post?.path}`).toBe("POST /pay");
    expect(post?.query.get("recipient")).toBe(MERCHANT);
    expect(post?.query.get("amount")).toBe("1.2");
    expect(post?.query.get("spl-token")).toBe(PAYMENT_TOKEN.mint);
    expect(post?.query.getAll("reference")).toEqual(request.reference);
    expect(post?.body).toEqual({ account: payer.address });
  });

  it.each([
    [409, { error: "charge_not_payable", status: "expired" }, "expired"],
    [404, { error: "charge_not_found" }, "not-found"],
  ] as const)("reads the reason of a %i", async (status, body, problem) => {
    const api = apiWith(() => json(body, status));

    const error = await requestPaymentTransaction(
      api,
      longLink,
      payer.address,
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PaymentRequestError);
    expect(error).toMatchObject({ status, problem });
  });

  it.each([
    [403, { error: "account_mismatch" }],
    [503, { error: "rpc_unavailable" }],
  ] as const)("sets no problem on a %i", async (status, body) => {
    const api = apiWith(() => json(body, status));

    const error = await requestPaymentTransaction(
      api,
      longLink,
      payer.address,
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PaymentRequestError);
    expect(error).toMatchObject({ status, problem: undefined });
  });

  it("opens a new session and retries once on a 401", async () => {
    let posts = 0;
    const { api, seen } = recordingApi(async () => {
      posts += 1;
      return posts === 1
        ? json({ error: "invalid_session" }, 401)
        : json(await apiResponse(request));
    });

    await requestPaymentTransaction(api, longLink, payer.address);

    expect(seen.filter(({ path }) => path === "/auth/session")).toHaveLength(2);
    expect(
      seen.filter(({ method, path }) => method === "POST" && path === "/pay"),
    ).toHaveLength(2);
  });

  it("never signs a payment the API returns for another charge", async () => {
    const { api } = recordingApi(async () =>
      json(await apiResponse({ ...shortCharge, amount: 120_000_000n })),
    );
    const signer = spyingSigner();
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());

    const result = sendPayment({
      request: shortCharge,
      signer,
      requestTransaction: () =>
        requestPaymentTransaction(api, shortLink, payer.address),
      getLatestBlockhash: () => Promise.resolve(WALLET_LIFETIME),
      sendAndConfirm,
    });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
    expect(signer.signTransactions).not.toHaveBeenCalled();
    expect(sendAndConfirm).not.toHaveBeenCalled();
  });
});
