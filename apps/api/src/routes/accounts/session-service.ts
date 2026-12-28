import type { Address } from "@solana/kit";

import { loginChallenge } from "@repo/accounts/passkey-challenge";
import {
  isSignedBy,
  isUserVerified,
  type PasskeyAssertion,
} from "@repo/payments/webauthn";

import { SESSION_DAYS } from "#/config/sessions";
import type { AccountNumber } from "#/lib/account-number";
import { utcDay } from "#/lib/day";
import type { EmailCrypto } from "#/lib/email/crypto";
import { hashSecretToken, newSecretToken } from "#/lib/secret-token";
import type { FetchAccount } from "#/lib/solana-rpc";
import type { WalletAddresses } from "#/lib/wallet-address";
import type { LoginBudget } from "#/plugins/rate-limit";
import {
  readChain,
  readWallet,
  type RpcUnavailable,
} from "#/routes/accounts/chain";
import { attempt } from "#/routes/accounts/failures";
import type { AccountsModel } from "#/routes/accounts/model";
import {
  decodeBase64Url,
  parseAssertion,
} from "#/routes/accounts/passkey-request";
import type {
  AccountsRepository,
  StoredAccount,
} from "#/routes/accounts/repository";

export const CHALLENGE_TTL_MS = 5 * 60_000;

const DAY_MS = 24 * 60 * 60_000;

/** What the app sends to log in, with its bytes decoded. */
export type LoginRequest = {
  credentialId: Uint8Array;
  /** As the API gave it: what the passkey signed names it. */
  nonce: string;
  assertion: PasskeyAssertion;
};

/** `undefined` if some field isn't canonical base64url. Lengths: the model's. */
export function parseLoginRequest({
  credentialId,
  nonce,
  assertion,
}: AccountsModel["sessionBody"]): LoginRequest | undefined {
  const id = decodeBase64Url(credentialId);
  const answer = parseAssertion(assertion);
  return id === undefined || answer === undefined
    ? undefined
    : { credentialId: id, nonce, assertion: answer };
}

/** What a student with a session is told about themselves. */
export type Student = { address: Address; email: string };

export type LoginResult =
  | ({ ok: true; token: string } & Student)
  | {
      ok: false;
      error:
        | "challenge_expired"
        | "unknown_passkey"
        | "no_wallet"
        | "invalid_signature";
    }
  | { ok: false; error: "rate_limited"; retryAfter: number }
  | RpcUnavailable;

/** The last day a session used now works. */
const lastDay = () => utcDay(new Date(Date.now() + SESSION_DAYS * DAY_MS));

export type StudentSessionServiceDeps = {
  accounts: Pick<
    AccountsRepository,
    | "saveChallenge"
    | "hasChallenge"
    | "useChallenge"
    | "deleteExpiredChallenges"
    | "findAccount"
    | "findAccountByPasskey"
    | "openSession"
    | "findSession"
    | "extendSession"
    | "closeSession"
    | "deleteExpiredSessions"
  >;
  walletAddresses: WalletAddresses;
  fetchAccount: FetchAccount;
  emailCrypto: Pick<EmailCrypto, "decryptEmail">;
  loginBudget: LoginBudget;
};

/**
 * Students' sessions, opened with their passkey. Like the wallet's service, it
 * logs nothing and anything unexpected throws a `StudentWalletError`.
 */
export function createStudentSessionService({
  accounts,
  walletAddresses,
  fetchAccount,
  emailCrypto,
  loginBudget,
}: StudentSessionServiceDeps) {
  const findWallet = ({ number, wallet_number }: StoredAccount) =>
    attempt("work out the wallet", () =>
      walletAddresses(number, wallet_number),
    );

  const readEmail = ({ email_encrypted, email_hmac }: StoredAccount) =>
    attempt("decrypt the email", () =>
      emailCrypto.decryptEmail(email_encrypted, email_hmac),
    );

  async function newChallenge() {
    const { token: nonce, hash } = newSecretToken();
    const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);
    await attempt("save the challenge", () =>
      accounts.saveChallenge({ nonce_hash: hash, expires_at: expiresAt }),
    );
    return { nonce, expiresAt };
  }

  /**
   * A token for the account's passkey, ending its other passkeys' sessions.
   * `undefined` if the passkey is no longer the account's.
   */
  async function open(
    account: AccountNumber,
    credentialId: Uint8Array,
  ): Promise<string | undefined> {
    const { token, hash } = newSecretToken();
    const opened = await attempt("open the session", () =>
      accounts.openSession(
        {
          token_hash: hash,
          credential_id: credentialId,
          expires_on: lastDay(),
        },
        account,
      ),
    );
    return opened ? token : undefined;
  }

  /**
   * Checks the passkey's signature of the nonce against the key its wallet has
   * on-chain. The challenge is used up last, so the app can send the same
   * signature again after a failure to read the chain.
   */
  async function login({
    credentialId,
    nonce,
    assertion,
  }: LoginRequest): Promise<LoginResult> {
    const nonceHash = hashSecretToken(nonce);
    const alive = await attempt("find the challenge", () =>
      accounts.hasChallenge(nonceHash, new Date()),
    );
    if (!alive) return { ok: false, error: "challenge_expired" };

    const account = await attempt("find the passkey", () =>
      accounts.findAccountByPasskey(credentialId),
    );
    if (account === undefined) return { ok: false, error: "unknown_passkey" };
    const budget = loginBudget(account.number);
    if (!budget.ok) {
      return {
        ok: false,
        error: "rate_limited",
        retryAfter: budget.retryAfter,
      };
    }

    const { config, address } = await findWallet(account);
    const onChain = await readChain("read the wallet", () =>
      fetchAccount(config),
    );
    if (!onChain.ok) return onChain;
    const wallet = await readWallet(onChain.value);
    if (wallet === null) return { ok: false, error: "no_wallet" };

    const signed = await attempt("check the signature", () =>
      isSignedBy(wallet.passkey, loginChallenge(nonce), assertion),
    );
    if (!signed || !isUserVerified(assertion)) {
      return { ok: false, error: "invalid_signature" };
    }
    const email = await readEmail(account);

    // Another login with the same challenge may have used it first.
    const used = await attempt("use the challenge", () =>
      accounts.useChallenge(nonceHash, new Date()),
    );
    if (!used) return { ok: false, error: "challenge_expired" };
    const token = await open(account.number, credentialId);
    return token === undefined
      ? { ok: false, error: "unknown_passkey" }
      : { ok: true, token, address, email };
  }

  return {
    newChallenge,
    login,
    open,

    findSession: (token: string) =>
      attempt("find the session", () =>
        accounts.findSession(hashSecretToken(token), utcDay(new Date())),
      ),

    /** `undefined` if the account is gone. Never reads the chain. */
    async read(number: AccountNumber): Promise<Student | undefined> {
      const account = await attempt("find account", () =>
        accounts.findAccount(number),
      );
      if (account === undefined) return undefined;
      const { address } = await findWallet(account);
      return { address, email: await readEmail(account) };
    },

    /** Counts its days again from today. */
    extend: (token: string) =>
      attempt("extend the session", () =>
        accounts.extendSession(hashSecretToken(token), lastDay()),
      ),

    close: (token: string) =>
      attempt("close the session", () =>
        accounts.closeSession(hashSecretToken(token)),
      ),

    deleteExpiredChallenges: () =>
      attempt("delete expired challenges", () =>
        accounts.deleteExpiredChallenges(new Date()),
      ),

    deleteExpiredSessions: () =>
      attempt("delete expired sessions", () =>
        accounts.deleteExpiredSessions(utcDay(new Date())),
      ),
  };
}

export type StudentSessionService = ReturnType<
  typeof createStudentSessionService
>;
