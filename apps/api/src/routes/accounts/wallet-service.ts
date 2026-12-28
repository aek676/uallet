import { type Address, bytesEqual } from "@solana/kit";

import type { Token } from "@repo/payments/config";
import { readSwigWallet } from "@repo/payments/swig-wallet";
import {
  checkSwigWalletCreation,
  type SwigWalletCreationProblem,
  type SwigWalletCreationTransaction,
} from "@repo/payments/swig-wallet-creation";
import type { PasskeyAssertion } from "@repo/payments/webauthn";

import { WALLETS_PER_DAY } from "#/config/wallets";
import type { AccountNumber } from "#/lib/account-number";
import { type FeePayer, signAsFeePayer } from "#/lib/fee-payer";
import type { Session } from "#/lib/session-token";
import {
  type FetchAccount,
  type GetLatestBlockhash,
  type GetSlot,
  rpcErrorCode,
  type SendAndConfirm,
} from "#/lib/solana-rpc";
import type { StudentSessions } from "#/lib/student-session";
import type { WalletAddresses } from "#/lib/wallet-address";
import type { AccountsModel } from "#/routes/accounts/model";
import type { AccountsRepository } from "#/routes/accounts/repository";

/** What the app sends to create its wallet, with its bytes decoded. */
export type WalletRequest = {
  credentialId: Uint8Array;
  /** The passkey's compressed public key, 33 bytes. */
  passkey: Uint8Array;
  slot: bigint;
  assertion: PasskeyAssertion;
};

/** Only the canonical encoding: each value has one text. */
function decodeBase64Url(text: string): Uint8Array | undefined {
  const bytes = Buffer.from(text, "base64url");
  return bytes.toString("base64url") === text
    ? new Uint8Array(bytes)
    : undefined;
}

/** `undefined` if some field isn't canonical base64url. Lengths: the model's. */
export function parseWalletRequest({
  credentialId,
  publicKey,
  slot,
  assertion,
}: AccountsModel["walletBody"]): WalletRequest | undefined {
  const id = decodeBase64Url(credentialId);
  const passkey = decodeBase64Url(publicKey);
  const authenticatorData = decodeBase64Url(assertion.authenticatorData);
  const clientDataJson = decodeBase64Url(assertion.clientDataJson);
  const signature = decodeBase64Url(assertion.signature);
  if (
    id === undefined ||
    passkey === undefined ||
    authenticatorData === undefined ||
    clientDataJson === undefined ||
    signature === undefined
  ) {
    return undefined;
  }
  return {
    credentialId: id,
    passkey,
    slot: BigInt(slot),
    assertion: { authenticatorData, clientDataJson, signature },
  };
}

/**
 * What an unexpected failure becomes: only the operation and the error's code
 * or name. The original (pg's, the RPC's, Swig's) isn't kept, not even as
 * `cause`: it carries parameters and addresses, and the request log prints the
 * error of a 500.
 */
export class StudentWalletError extends Error {
  override name = "StudentWalletError";
  readonly operation: string;
  // Not `code`: Elysia reads that one.
  readonly errorCode: string | number | undefined;

  constructor(operation: string, errorCode: string | number | undefined) {
    super(`Student wallet: ${operation} failed (${errorCode ?? "unknown"})`);
    this.operation = operation;
    this.errorCode = errorCode;
  }
}

async function attempt<T>(
  operation: string,
  call: () => T | Promise<T>,
): Promise<T> {
  try {
    return await call();
  } catch (error) {
    throw new StudentWalletError(operation, rpcErrorCode(error));
  }
}

type RpcUnavailable = {
  ok: false;
  error: "rpc_unavailable";
  operation: string;
  code: string | number | undefined;
};

/** A read of the chain: its failure is expected, so it's an answer. */
async function readChain<T>(
  operation: string,
  call: () => Promise<T>,
): Promise<{ ok: true; value: T } | RpcUnavailable> {
  try {
    return { ok: true, value: await call() };
  } catch (error) {
    return {
      ok: false,
      error: "rpc_unavailable",
      operation,
      code: rpcErrorCode(error),
    };
  }
}

export type PrepareWalletResult =
  | { ok: true; config: Address; feePayer: Address; slot: bigint }
  | { ok: false; error: "invalid_proof" | "wallet_exists" }
  | RpcUnavailable;

type Opened = { ok: true; session: Session; address: Address };

/** After the creation is counted: the day's count, for the route to warn. */
type Counted = { dailyCount: number };

type CreationFailure =
  | { ok: false; error: "wallet_exists" }
  | {
      ok: false;
      error: "sponsor_unavailable";
      code: string | number | undefined;
    }
  | {
      ok: false;
      error: "not_confirmed";
      reason: "rejected" | "failed" | "not_confirmed";
      code: string | number | undefined;
    };

export type CreateWalletResult =
  | Opened
  | (Opened & Counted)
  | (CreationFailure & Counted)
  | {
      ok: false;
      error:
        | "invalid_proof"
        | "wallet_exists"
        | "passkey_in_use"
        | "invalid_passkey"
        | "invalid_signature"
        | "signature_expired";
    }
  | { ok: false; error: "daily_limit_reached"; retryAfter: number }
  | RpcUnavailable;

const PROBLEM_ERRORS = {
  "invalid-passkey": "invalid_passkey",
  "invalid-signature": "invalid_signature",
  "user-not-verified": "invalid_signature",
  // Signing again with a new slot fixes both.
  "not-yet-valid": "signature_expired",
  expired: "signature_expired",
} as const satisfies Record<SwigWalletCreationProblem, string>;

const DAY_MS = 24 * 60 * 60_000;

const readWallet = (account: Awaited<ReturnType<FetchAccount>>) =>
  attempt("parse the wallet", () => readSwigWallet(account));

export type StudentWalletServiceDeps = {
  accounts: Pick<
    AccountsRepository,
    | "findAccount"
    | "savePasskey"
    | "hasPasskey"
    | "keepOnlyPasskey"
    | "deletePasskey"
    | "countWalletCreation"
  >;
  walletAddresses: WalletAddresses;
  fetchAccount: FetchAccount;
  getSlot: GetSlot;
  getLatestBlockhash: GetLatestBlockhash;
  feePayer: FeePayer;
  sendAndConfirm: SendAndConfirm;
  studentSessions: Pick<StudentSessions, "sign">;
  token: Pick<Token, "mint" | "decimals" | "programAddress">;
};

/**
 * Creates a student's wallet in one transaction, and opens their session.
 * It logs nothing: the routes log what each result carries, which never leads
 * to the student. Anything unexpected throws a `StudentWalletError`.
 */
export function createStudentWalletService({
  accounts,
  walletAddresses,
  fetchAccount,
  getSlot,
  getLatestBlockhash,
  feePayer,
  sendAndConfirm,
  studentSessions,
  token,
}: StudentWalletServiceDeps) {
  async function findWallet(number: AccountNumber) {
    const account = await attempt("find account", () =>
      accounts.findAccount(number),
    );
    if (account === undefined) return undefined;
    return attempt("work out the wallet", () =>
      walletAddresses(number, account.wallet_number),
    );
  }

  const readConfig = (config: Address) =>
    readChain("read the wallet", () => fetchAccount(config));

  async function open(
    number: AccountNumber,
    credentialId: Uint8Array,
    address: Address,
  ): Promise<Opened> {
    await attempt("keep the passkey", () =>
      accounts.keepOnlyPasskey(credentialId, number),
    );
    const session = await attempt("sign the session", () =>
      studentSessions.sign(number),
    );
    return { ok: true, session, address };
  }

  /** What the app needs to have the passkey sign (`signGuardian`). */
  async function prepare(number: AccountNumber): Promise<PrepareWalletResult> {
    const wallet = await findWallet(number);
    if (wallet === undefined) return { ok: false, error: "invalid_proof" };

    const [account, slot] = await Promise.all([
      readConfig(wallet.config),
      readChain("read the slot", () => getSlot()),
    ]);
    if (!account.ok) return account;
    if (!slot.ok) return slot;
    if ((await readWallet(account.value)) !== null) {
      return { ok: false, error: "wallet_exists" };
    }
    return {
      ok: true,
      config: wallet.config,
      feePayer: feePayer.address,
      slot: slot.value,
    };
  }

  /** Signs and sends the creation, once counted. */
  async function send(
    number: AccountNumber,
    wallet: Awaited<ReturnType<WalletAddresses>>,
    { credentialId, passkey }: WalletRequest,
    transaction: SwigWalletCreationTransaction,
  ): Promise<Opened | CreationFailure> {
    let signed;
    try {
      signed = await signAsFeePayer(feePayer, transaction);
    } catch (error) {
      return {
        ok: false,
        error: "sponsor_unavailable",
        code: rpcErrorCode(error),
      };
    }
    const sent = await attempt("send", () => sendAndConfirm(signed));
    if (sent.ok) return open(number, credentialId, wallet.address);

    const notConfirmed = {
      ok: false,
      error: "not_confirmed",
      reason: sent.error,
      code: sent.code,
    } as const;
    // Another request's creation may have landed, or this one after all.
    const account = await readConfig(wallet.config);
    if (!account.ok) return notConfirmed;
    let landed;
    try {
      landed = await readWallet(account.value);
    } catch {
      return notConfirmed;
    }
    // The passkey's row stays: the transaction may still land.
    if (landed === null) return notConfirmed;
    if (!bytesEqual(landed.passkey, passkey)) {
      await attempt("delete the passkey", () =>
        accounts.deletePasskey(credentialId, number),
      );
      return { ok: false, error: "wallet_exists" };
    }
    return landed.guarded
      ? open(number, credentialId, wallet.address)
      : notConfirmed;
  }

  async function createNow(
    number: AccountNumber,
    request: WalletRequest,
  ): Promise<CreateWalletResult> {
    const wallet = await findWallet(number);
    if (wallet === undefined) return { ok: false, error: "invalid_proof" };

    const [account, currentSlot, lifetime] = await Promise.all([
      readConfig(wallet.config),
      readChain("read the slot", () => getSlot()),
      readChain("read the blockhash", () => getLatestBlockhash()),
    ]);
    if (!account.ok) return account;
    if (!currentSlot.ok) return currentSlot;
    if (!lifetime.ok) return lifetime;

    const { credentialId, passkey, slot, assertion } = request;
    const check = await attempt("check the creation", () =>
      checkSwigWalletCreation({
        id: wallet.id,
        feePayer: feePayer.address,
        passkey,
        slot,
        assertion,
        token,
        lifetime: lifetime.value,
        currentSlot: currentSlot.value,
      }),
    );

    const existing = await readWallet(account.value);
    if (existing !== null) {
      // Repeating the request after a lost answer is safe. But the signature
      // that created the wallet is public on-chain, so whoever controls the
      // email could replay it to get a session: only while it's fresh (about
      // 8 minutes). After that the student logs in with the passkey (#106).
      if (
        !check.ok ||
        !existing.guarded ||
        !bytesEqual(existing.passkey, passkey)
      ) {
        return { ok: false, error: "wallet_exists" };
      }
      // The signature doesn't cover the credential id: a replay with another
      // one would replace the student's. The real one was saved before sending.
      const known = await attempt("find the passkey", () =>
        accounts.hasPasskey(credentialId, number),
      );
      return known
        ? open(number, credentialId, wallet.address)
        : { ok: false, error: "wallet_exists" };
    }
    if (!check.ok) return { ok: false, error: PROBLEM_ERRORS[check.problem] };
    // Saved before anything is sent, so a wallet that lands has its credential.
    const saved = await attempt("save the passkey", () =>
      accounts.savePasskey(credentialId, number),
    );
    if (!saved) return { ok: false, error: "passkey_in_use" };

    // Counted last, right before signing: each one costs the fee payer rent.
    const now = Date.now();
    const dailyCount = await attempt("count the creation", () =>
      accounts.countWalletCreation(
        new Date(now).toISOString().slice(0, 10),
        WALLETS_PER_DAY,
      ),
    );
    if (dailyCount === undefined) {
      return {
        ok: false,
        error: "daily_limit_reached",
        // Until the next UTC day.
        retryAfter: Math.ceil((DAY_MS - (now % DAY_MS)) / 1000),
      };
    }
    const result = await send(number, wallet, request, check.transaction);
    return { ...result, dailyCount };
  }

  const creating = new Map<AccountNumber, Promise<unknown>>();

  /**
   * One at a time per account, in this process: two at once would both be sent,
   * and the fee payer would pay for the one Swig refuses. The second finds the
   * wallet created. Between processes only that fee is at stake.
   */
  async function create(
    number: AccountNumber,
    request: WalletRequest,
  ): Promise<CreateWalletResult> {
    const previous = creating.get(number);
    const run = async () => {
      // Its failure is its own request's.
      await previous?.catch(() => undefined);
      return createNow(number, request);
    };
    const current = run();
    creating.set(number, current);
    try {
      return await current;
    } finally {
      if (creating.get(number) === current) creating.delete(number);
    }
  }

  return { prepare, create };
}

export type StudentWalletService = ReturnType<
  typeof createStudentWalletService
>;
