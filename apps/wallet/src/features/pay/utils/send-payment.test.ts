import {
  AccountRole,
  type Address,
  appendTransactionMessageInstructions,
  address,
  assertIsTransactionWithinSizeLimit,
  blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  generateKeyPairSigner,
  getBase64Encoder,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getTransactionDecoder,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type TransactionModifyingSigner,
  type TransactionPartialSigner,
  type TransactionSigner,
  verifySignature,
} from "@solana/kit";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApiSessions } from "@repo/api-client/session";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { createReference } from "@repo/payments/reference";
import type { TransferRequest } from "@repo/payments/solana-pay";
import {
  buildPaymentInstructions,
  buildPaymentTransaction,
  type PaymentTransaction,
} from "@repo/payments/transfer";

import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import {
  classifyPaymentFailure,
  PaymentRequestError,
  PaymentSendError,
} from "#/features/pay/utils/payment-failure";
import {
  type PaymentTransactionResponse,
  UnexpectedPaymentTransactionError,
} from "#/features/pay/utils/payment-transaction";
import {
  CONFIRMATION_TIMEOUT_MS,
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
/** Another blockhash, to change a transaction after it was signed. */
const OTHER_LIFETIME = {
  blockhash: blockhash("4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM"),
  lastValidBlockHeight: 123_456_800n,
};

const payer = await generateKeyPairSigner();
const feePayer = await generateKeyPairSigner();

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
const shortLink: PaymentLink = { reference: shortReference };

/** The payment of `charge` by `account`, unsigned, as the API builds it. */
async function unsignedPayment(
  charge: TransferRequest = request,
  account: Address = payer.address,
  lifetime = LIFETIME,
) {
  const transaction = await buildPaymentTransaction({
    request: charge,
    feePayer: feePayer.address,
    authority: account,
    token: PAYMENT_TOKEN,
    lifetime,
  });
  assertIsTransactionWithinSizeLimit(transaction);
  return transaction;
}

function toResponse(
  transaction: PaymentTransaction,
): PaymentTransactionResponse {
  return {
    transaction: getBase64EncodedWireTransaction(transaction),
    lastValidBlockHeight: String(LIFETIME.lastValidBlockHeight),
  };
}

/** What the API answers: the payment of `charge` by `account`, signed by the fee payer. */
async function apiResponse(
  charge: TransferRequest = request,
  account: Address = payer.address,
): Promise<PaymentTransactionResponse> {
  const transaction = await unsignedPayment(charge, account);
  const [signatures] = await feePayer.signTransactions([transaction]);
  return toResponse({
    ...transaction,
    signatures: { ...transaction.signatures, ...signatures },
  });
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
  vi.useRealTimers();
});

function pay({
  signer = payer,
  response = apiResponse(),
  sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve()),
}: {
  signer?: TransactionSigner;
  response?: Promise<PaymentTransactionResponse>;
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
      sendAndConfirm,
    }),
  };
}

describe("sendPayment", () => {
  it("signs and sends the API's payment, keeping its blockhash and the fee payer's signature", async () => {
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const { requestTransaction, result } = pay({ sendAndConfirm });
    const signature = await result;

    expect(requestTransaction).toHaveBeenCalledWith(request);
    const [sent] = sendAndConfirm.mock.calls[0] ?? [];
    const expected = await unsignedPayment();
    expect(sent?.messageBytes).toEqual(expected.messageBytes);
    expect(sent?.lifetimeConstraint).toEqual(LIFETIME);
    expect(sent && getSignatureFromTransaction(sent)).toBe(signature);
    expect(Object.keys(sent?.signatures ?? {}).toSorted()).toEqual(
      [feePayer.address, payer.address].toSorted(),
    );
    for (const signer of [feePayer, payer]) {
      const sentSignature = sent?.signatures[signer.address];
      expect(sentSignature).toBeTruthy();
      expect(
        sentSignature &&
          (await verifySignature(
            signer.keyPair.publicKey,
            sentSignature,
            expected.messageBytes,
          )),
      ).toBe(true);
    }
  });

  it("works with a wallet that signs through modifyAndSignTransactions", async () => {
    const { result } = pay({ signer: modifyingSigner() });

    await expect(result).resolves.toEqual(expect.any(String));
  });

  it("keeps the fee payer's signature when the wallet returns it empty", async () => {
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const signer = modifyingSigner((transaction) =>
      Promise.resolve({
        ...transaction,
        signatures: { ...transaction.signatures, [feePayer.address]: null },
      }),
    );
    const { result } = pay({ signer, sendAndConfirm });

    await expect(result).resolves.toEqual(expect.any(String));
    const [sent] = sendAndConfirm.mock.calls[0] ?? [];
    expect(sent?.signatures[feePayer.address]).not.toBeNull();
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
    const { result } = pay({
      response: Promise.resolve({ ...response, lastValidBlockHeight: "1" }),
    });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
  });

  it.each([
    ["is missing", undefined],
    ["is empty", ""],
    ["isn't a number", "soon"],
    ["is negative", "-1"],
    ["is a decimal", "1.5"],
    ["is beyond a u64", "18446744073709551616"],
  ])(
    "never signs when lastValidBlockHeight %s",
    async (_, lastValidBlockHeight) => {
      const signer = spyingSigner();
      const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
      const answer = await apiResponse();
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- simulates a malformed answer
      const response = {
        ...answer,
        lastValidBlockHeight,
      } as PaymentTransactionResponse;
      const { result } = pay({
        signer,
        response: Promise.resolve(response),
        sendAndConfirm,
      });

      await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
      expect(signer.signTransactions).not.toHaveBeenCalled();
      expect(sendAndConfirm).not.toHaveBeenCalled();
    },
  );

  it("never sends a transaction the wallet changed while signing", async () => {
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const signer = modifyingSigner(() =>
      buildPaymentTransaction({
        request: { ...request, amount: 120_000_000n },
        feePayer: feePayer.address,
        authority: payer.address,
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

  it.each([
    [
      "the fee payer's signature is missing",
      async () => {
        const transaction = await unsignedPayment();
        return toResponse(transaction);
      },
    ],
    [
      "the fee payer's signature is of other bytes",
      async () => {
        const transaction = await unsignedPayment();
        const other = await unsignedPayment({ ...request, amount: 1n });
        const [signatures] = await feePayer.signTransactions([other]);
        return toResponse({ ...transaction, signatures });
      },
    ],
    [
      "the student is the fee payer",
      async () => {
        const transaction = await buildPaymentTransaction({
          request,
          feePayer: payer.address,
          authority: payer.address,
          token: PAYMENT_TOKEN,
          lifetime: LIFETIME,
        });
        assertIsTransactionWithinSizeLimit(transaction);
        const [signatures] = await payer.signTransactions([transaction]);
        return toResponse({ ...transaction, signatures });
      },
    ],
    [
      "the blockhash changed after the fee payer signed",
      async () => {
        const signed = await apiResponse();
        const transaction = await unsignedPayment(
          request,
          payer.address,
          OTHER_LIFETIME,
        );
        const { signatures } = getTransactionDecoder().decode(
          getBase64Encoder().encode(signed.transaction),
        );
        return toResponse({ ...transaction, signatures });
      },
    ],
    [
      "an extra signer is present",
      async () => {
        const extra = await generateKeyPairSigner();
        const instructions = await buildPaymentInstructions({
          request,
          authority: createNoopSigner(payer.address),
          token: PAYMENT_TOKEN,
        });
        const transaction = compileTransaction(
          pipe(
            createTransactionMessage({ version: 0 }),
            (message) =>
              setTransactionMessageFeePayer(feePayer.address, message),
            (message) =>
              setTransactionMessageLifetimeUsingBlockhash(LIFETIME, message),
            (message) =>
              appendTransactionMessageInstructions(
                [
                  ...instructions,
                  {
                    programAddress: MERCHANT,
                    accounts: [
                      {
                        address: extra.address,
                        role: AccountRole.READONLY_SIGNER,
                      },
                    ],
                  },
                ],
                message,
              ),
          ),
        );
        assertIsTransactionWithinSizeLimit(transaction);
        const [feePayerSignatures] = await feePayer.signTransactions([
          transaction,
        ]);
        return toResponse({
          ...transaction,
          signatures: { ...transaction.signatures, ...feePayerSignatures },
        });
      },
    ],
    [
      "the student's signature is already there",
      async () => {
        const transaction = await unsignedPayment();
        const [a] = await feePayer.signTransactions([transaction]);
        const [b] = await payer.signTransactions([transaction]);
        return toResponse({ ...transaction, signatures: { ...a, ...b } });
      },
    ],
  ])("never signs when %s", async (_, build) => {
    const signer = spyingSigner();
    const sendAndConfirm = vi.fn<SendAndConfirm>(() => Promise.resolve());
    const { result } = pay({ signer, response: build(), sendAndConfirm });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
    expect(signer.signTransactions).not.toHaveBeenCalled();
    expect(sendAndConfirm).not.toHaveBeenCalled();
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
      lastValidBlockHeight: LIFETIME.lastValidBlockHeight,
    });
  });

  it("stops waiting for the confirmation after its own deadline, with the signature", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { promise: called, resolve: onCall } = Promise.withResolvers<void>();
    // Like Kit: never confirms, rejects when the signal aborts.
    const sendAndConfirm = vi.fn<SendAndConfirm>(
      (_, abortSignal) =>
        new Promise((_resolve, reject) => {
          abortSignal.addEventListener("abort", () => {
            reject(new Error("aborted", { cause: abortSignal.reason }));
          });
          onCall();
        }),
    );
    const { result } = pay({ sendAndConfirm });
    const settled = result.catch((caught: unknown) => caught);

    await called;
    await vi.advanceTimersByTimeAsync(CONFIRMATION_TIMEOUT_MS - 1);
    expect(sendAndConfirm.mock.calls[0]?.[1].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const error = await settled;
    const [sentTransaction] = sendAndConfirm.mock.calls[0] ?? [];
    expect(error).toBeInstanceOf(PaymentSendError);
    expect(classifyPaymentFailure(error)).toEqual({
      kind: "unknown",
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

  it.each([
    [
      409,
      { error: "charge_not_payable", status: "expired" },
      { kind: "not-payable", problem: "expired" },
    ],
    [
      409,
      { error: "merchant_not_registered" },
      { kind: "not-payable", problem: "merchant-not-registered" },
    ],
    [
      404,
      { error: "charge_not_found" },
      { kind: "not-payable", problem: "not-found" },
    ],
    [429, { error: "rate_limited" }, { kind: "rate-limited" }],
    [503, { error: "rpc_unavailable" }, { kind: "busy" }],
    [503, { error: "sponsor_unavailable" }, { kind: "busy" }],
  ] as const)("reads the reason of a %i %o", async (status, body, refusal) => {
    const api = apiWith(() => json(body, status));

    const error = await requestPaymentTransaction(
      api,
      shortLink,
      payer.address,
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PaymentRequestError);
    expect(error).toMatchObject({ status, refusal });
  });

  it("sets no reason on a 403", async () => {
    const api = apiWith(() => json({ error: "account_mismatch" }, 403));

    const error = await requestPaymentTransaction(
      api,
      shortLink,
      payer.address,
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(PaymentRequestError);
    expect(error).toMatchObject({ status: 403, refusal: undefined });
  });

  it("opens a new session and retries once on a 401", async () => {
    let posts = 0;
    const { api, seen } = recordingApi(async () => {
      posts += 1;
      return posts === 1
        ? json({ error: "invalid_session" }, 401)
        : json(await apiResponse(request));
    });

    await requestPaymentTransaction(api, shortLink, payer.address);

    expect(seen.filter(({ path }) => path === "/auth/session")).toHaveLength(2);
    expect(
      seen.filter(
        ({ method, path }) =>
          method === "POST" && path === `/pay/${shortReference}`,
      ),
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
      sendAndConfirm,
    });

    await expect(result).rejects.toThrow(UnexpectedPaymentTransactionError);
    expect(signer.signTransactions).not.toHaveBeenCalled();
    expect(sendAndConfirm).not.toHaveBeenCalled();
  });
});
