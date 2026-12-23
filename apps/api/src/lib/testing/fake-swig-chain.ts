import {
  type Address,
  blockhash,
  getCompiledTransactionMessageDecoder,
  type MaybeEncodedAccount,
  type Transaction,
} from "@solana/kit";

import {
  SECP256R1_PROGRAM_ADDRESS,
  SWIG_PROGRAM_ADDRESS,
} from "@repo/payments/swig-payment";
import { swigWalletAccount } from "@repo/payments/testing/swig-wallet-account";

import type { SendResult } from "#/lib/solana-rpc";

/** Where the passkey's key is in the secp256r1 instruction's data. */
const PASSKEY_OFFSET = 16;

/** The wallet a sent creation makes: its account and its passkey. */
function createdWallet({ messageBytes }: Transaction) {
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  if (message.version !== 1) throw new Error("Not a v1 transaction");
  const instructions = message.instructionPayloads.map((payload, index) => ({
    program:
      message.staticAccounts[
        message.instructionHeaders[index]?.programAccountIndex ?? -1
      ],
    accounts: payload.instructionAccountIndices.map(
      (account) => message.staticAccounts[account],
    ),
    data: new Uint8Array(payload.instructionData),
  }));
  const config = instructions.find(
    ({ program }) => program === SWIG_PROGRAM_ADDRESS,
  )?.accounts[0];
  const passkey = instructions
    .find(({ program }) => program === SECP256R1_PROGRAM_ADDRESS)
    ?.data.slice(PASSKEY_OFFSET, PASSKEY_OFFSET + 33);
  if (config === undefined || passkey === undefined) {
    throw new Error("Not a wallet's creation");
  }
  return { config, passkey };
}

/**
 * What a send does:
 * - `confirm`: the wallet lands and the RPC says so.
 * - `lose`: it lands, but the RPC doesn't confirm it in time.
 * - `drop`: it never lands.
 * - `reject`: the RPC refuses to send it.
 */
export type SendBehaviour = "confirm" | "lose" | "drop" | "reject";

/**
 * A chain in memory, only for wallet creations: a sent transaction makes the
 * `config` account it names, with the passkey it carries. It checks no
 * signature (the API's checks do that) and, like Swig, creates a wallet once.
 */
export function createFakeSwigChain({ slot = 10_000n } = {}) {
  const accounts = new Map<Address, MaybeEncodedAccount>();
  const sent: Transaction[] = [];
  /** For the next sends, in order; then `confirm`. */
  const behaviours: SendBehaviour[] = [];
  let currentSlot = slot;

  return {
    accounts,
    sent,
    behaviours,
    advance(slots: bigint) {
      currentSlot += slots;
    },
    fetchAccount: (address: Address) =>
      Promise.resolve<MaybeEncodedAccount>(
        accounts.get(address) ?? { exists: false, address },
      ),
    getSlot: () => Promise.resolve(currentSlot),
    getLatestBlockhash: () =>
      Promise.resolve({
        blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
        lastValidBlockHeight: 1_000n,
      }),
    sendAndConfirm: (transaction: Transaction): Promise<SendResult> => {
      if (Object.values(transaction.signatures).includes(null)) {
        return Promise.reject(new Error("The transaction isn't signed"));
      }
      sent.push(transaction);
      const behaviour = behaviours.shift() ?? "confirm";
      if (behaviour === "reject") {
        return Promise.resolve({ ok: false, error: "rejected" });
      }
      if (behaviour === "drop") {
        return Promise.resolve({ ok: false, error: "not_confirmed" });
      }
      const { config, passkey } = createdWallet(transaction);
      if (accounts.has(config)) {
        return Promise.resolve({ ok: false, error: "failed" });
      }
      accounts.set(config, swigWalletAccount(config, passkey));
      return Promise.resolve(
        behaviour === "lose"
          ? { ok: false, error: "not_confirmed" }
          : { ok: true },
      );
    },
  };
}
