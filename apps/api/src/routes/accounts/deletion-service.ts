import { deleteAccountChallenge } from "@repo/accounts/passkey-challenge";
import type { Token } from "@repo/payments/config";
import {
  getAssociatedTokenAddress,
  readTokenBalance,
} from "@repo/payments/token-account";
import {
  isSignedBy,
  isUserVerified,
  type PasskeyAssertion,
} from "@repo/payments/webauthn";

import type { AccountNumber } from "#/lib/account-number";
import { hashSecretToken } from "#/lib/secret-token";
import type { FetchAccount } from "#/lib/solana-rpc";
import type { WalletAddresses } from "#/lib/wallet-address";
import {
  readChain,
  readWallet,
  type RpcUnavailable,
} from "#/routes/accounts/lib/chain";
import { attempt, StudentWalletError } from "#/routes/accounts/lib/failures";
import { parseAssertion } from "#/routes/accounts/lib/passkey-request";
import type { AccountsModel } from "#/routes/accounts/model";
import type { AccountsRepository } from "#/routes/accounts/repository";

/** What the app sends to delete the account, with its bytes decoded. */
export type DeletionRequest = {
  /** As the API gave it: what the passkey signed names it. */
  nonce: string;
  assertion: PasskeyAssertion;
};

/** `undefined` if some field isn't canonical base64url. Lengths: the model's. */
export function parseDeletionRequest({
  nonce,
  assertion,
}: AccountsModel["deletionBody"]): DeletionRequest | undefined {
  const answer = parseAssertion(assertion);
  return answer === undefined ? undefined : { nonce, assertion: answer };
}

export type DeletionResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | "challenge_expired"
        | "invalid_session"
        | "no_wallet"
        | "invalid_signature"
        | "balance_not_zero";
    }
  | RpcUnavailable;

export type AccountDeletionServiceDeps = {
  accounts: Pick<
    AccountsRepository,
    "hasChallenge" | "useChallenge" | "findAccount" | "deleteAccount"
  >;
  walletAddresses: WalletAddresses;
  fetchAccount: FetchAccount;
  token: Pick<Token, "mint" | "programAddress">;
};

/**
 * Deletes a student's account: with their passkey, not just a session, and only
 * with nothing in the wallet. Like the session's service, it logs nothing and
 * anything unexpected throws a `StudentWalletError`.
 */
export function createAccountDeletionService({
  accounts,
  walletAddresses,
  fetchAccount,
  token,
}: AccountDeletionServiceDeps) {
  /**
   * The challenge is used up last, so the app can send the same signature again
   * after a failure to read the chain.
   */
  async function deleteAccount(
    number: AccountNumber,
    { nonce, assertion }: DeletionRequest,
  ): Promise<DeletionResult> {
    const nonceHash = hashSecretToken(nonce);
    const alive = await attempt("find the challenge", () =>
      accounts.hasChallenge(nonceHash, new Date()),
    );
    if (!alive) return { ok: false, error: "challenge_expired" };

    const account = await attempt("find account", () =>
      accounts.findAccount(number),
    );
    if (account === undefined) return { ok: false, error: "invalid_session" };
    const { config, address } = await attempt("work out the wallet", () =>
      walletAddresses(account.number, account.wallet_number),
    );
    const onChain = await readChain("read the wallet", () =>
      fetchAccount(config),
    );
    if (!onChain.ok) return onChain;
    const wallet = await readWallet(onChain.value);
    if (wallet === null) return { ok: false, error: "no_wallet" };

    const signed = await attempt("check the signature", () =>
      isSignedBy(wallet.passkey, deleteAccountChallenge(nonce), assertion),
    );
    if (!signed || !isUserVerified(assertion)) {
      return { ok: false, error: "invalid_signature" };
    }

    // Read last, to be as late as it can.
    const ata = await attempt("work out the token account", () =>
      getAssociatedTokenAddress(address, token),
    );
    const tokenAccount = await readChain("read the balance", () =>
      fetchAccount(ata),
    );
    if (!tokenAccount.ok) return tokenAccount;
    const balance = readTokenBalance(
      tokenAccount.value.exists ? tokenAccount.value : null,
      { ata, owner: address, token },
    );
    // Not zero either. The reason stays out: it names the accounts.
    if ("invalid" in balance) {
      throw new StudentWalletError("read the balance", "unexpected_account");
    }
    if (balance.amount > 0n) return { ok: false, error: "balance_not_zero" };

    // Another request with the same challenge may have used it first.
    const used = await attempt("use the challenge", () =>
      accounts.useChallenge(nonceHash, new Date()),
    );
    if (!used) return { ok: false, error: "challenge_expired" };
    const deleted = await attempt("delete the account", () =>
      accounts.deleteAccount(account.number),
    );
    return deleted ? { ok: true } : { ok: false, error: "invalid_session" };
  }

  return { deleteAccount };
}

export type AccountDeletionService = ReturnType<
  typeof createAccountDeletionService
>;
