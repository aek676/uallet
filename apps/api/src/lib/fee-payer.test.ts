import {
  type Address,
  appendTransactionMessageInstruction,
  assertIsFullySignedTransaction,
  blockhash,
  compileTransaction,
  createKeyPairSignerFromPrivateKeyBytes,
  createTransactionMessage,
  generateKeyPairSigner,
  getAddressEncoder,
  getPublicKeyFromAddress,
  getTransactionSize,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  verifySignature,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import { paymentFixture } from "@repo/payments/testing/payment-fixtures";
import { buildPaymentTransaction } from "@repo/payments/transfer";

import {
  createKeypairFeePayer,
  type FeePayer,
  signAsFeePayer,
} from "#/lib/fee-payer";

async function unsignedPayment(feePayer: Address) {
  const payer = await generateKeyPairSigner();
  const transaction = await buildPaymentTransaction({
    request: {
      recipient: paymentFixture.recipient,
      amount: paymentFixture.amount,
      splToken: PAYMENT_TOKEN.mint,
      reference: paymentFixture.reference,
    },
    feePayer,
    authority: payer.address,
    token: PAYMENT_TOKEN,
    lifetime: {
      blockhash: blockhash("EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k"),
      lastValidBlockHeight: 100n,
    },
  });
  return { transaction, payer: payer.address };
}

async function keypairBytes() {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const { address } = await createKeyPairSignerFromPrivateKeyBytes(seed);
  return Uint8Array.from([...seed, ...getAddressEncoder().encode(address)]);
}

describe("signAsFeePayer", () => {
  it("adds the fee payer's valid signature and leaves the payer's empty", async () => {
    const feePayer = await createKeypairFeePayer(await keypairBytes());
    const { transaction, payer } = await unsignedPayment(feePayer.address);

    const signed = await signAsFeePayer(feePayer, transaction);

    const signature = signed.signatures[feePayer.address];
    if (signature === undefined || signature === null) {
      throw new Error("The fee payer didn't sign");
    }
    expect(signed.signatures[payer]).toBeNull();
    expect(
      await verifySignature(
        await getPublicKeyFromAddress(feePayer.address),
        signature,
        signed.messageBytes,
      ),
    ).toBe(true);
    expect(Object.isFrozen(signed.signatures)).toBe(true);
  });

  it("fully signs a v1 transaction larger than v0 allows", async () => {
    const feePayer = await createKeypairFeePayer(await keypairBytes());
    const transaction = compileTransaction(
      pipe(
        createTransactionMessage({ version: 1 }),
        (message) => setTransactionMessageFeePayer(feePayer.address, message),
        (message) =>
          setTransactionMessageLifetimeUsingBlockhash(
            {
              blockhash: blockhash(
                "EETubP5AKHgjPAhzPAFcb8BAY1hMH639CWCFTqi3hq1k",
              ),
              lastValidBlockHeight: 100n,
            },
            message,
          ),
        (message) =>
          appendTransactionMessageInstruction(
            {
              programAddress: paymentFixture.recipient,
              data: new Uint8Array(2_000),
            },
            message,
          ),
      ),
    );

    const signed = await signAsFeePayer(feePayer, transaction);

    expect(getTransactionSize(signed)).toBeGreaterThan(1232);
    expect(() => {
      assertIsFullySignedTransaction(signed);
    }).not.toThrow();
  });

  it("throws when the signer returns no signature of its own", async () => {
    const { transaction } = await unsignedPayment(
      (await generateKeyPairSigner()).address,
    );
    const fake: FeePayer = {
      address: (await generateKeyPairSigner()).address,
      signTransactions: () => Promise.resolve([{}]),
    };

    await expect(signAsFeePayer(fake, transaction)).rejects.toThrow(
      "didn't sign",
    );
  });
});
