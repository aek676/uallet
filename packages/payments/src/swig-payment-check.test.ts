import {
  address,
  blockhash,
  compileTransaction,
  createTransactionMessage,
  getTransactionEncoder,
  type Instruction,
  pipe,
  type ReadonlyUint8Array,
  setTransactionMessageConfig,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import {
  passkeyPaymentFixtures,
  paymentSwigFixture,
  swigDevnetPaymentFixtures,
} from "@repo/payments/testing/payment-fixtures";
import { createSoftwarePasskey } from "@repo/payments/testing/software-passkey";

import { EURC, TOKEN_2022_PROGRAM_ADDRESS } from "./config";
import { createReference } from "./reference";
import {
  buildSwigPaymentInstructions,
  buildSwigPaymentTransaction,
  SWIG_PAYMENT_LIMITS,
  type SwigPaymentTransactionInput,
} from "./swig-payment";
import {
  checkSwigPayment,
  rebuildSwigPayment,
  type SwigPaymentExpectation,
} from "./swig-payment-check";
import { buildPaymentTransaction } from "./transfer";

const feePayer = address("5ZiE3vAkrdXBgyFL7KqG3RoEGBws4CjRcXVbABDLZTgx");
const passkey = createSoftwarePasskey();
const lifetime = {
  blockhash: blockhash("EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N"),
  lastValidBlockHeight: 1_000n,
};
/** The API's own, newer than the wallet's. */
const apiLifetime = {
  blockhash: blockhash("4NxcwpwRsrXLFX6knGRmw6dP8N8zGZPmqkhVyB3WvRQ3"),
  lastValidBlockHeight: 2_000n,
};
const SIGNED_SLOT = 1_000n;

const payment: SwigPaymentTransactionInput = {
  request: {
    recipient: address("DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99"),
    amount: 1_200_000n,
    splToken: EURC.mint,
    reference: [createReference()],
    label: "Cafetería Central",
  },
  wallet: {
    config: address("2sfAeaW2jwkP53mG4iaMKUJFG5Xvo5ms5Taqmne5Pyv7"),
    passkey: passkey.publicKey,
    counter: 4,
  },
  slot: SIGNED_SLOT,
  token: EURC,
  sign: passkey.sign,
  feePayer,
  lifetime,
};

const expected: SwigPaymentExpectation = {
  request: payment.request,
  wallet: payment.wallet,
  feePayer,
  token: EURC,
  currentSlot: SIGNED_SLOT + 10n,
  lifetime: apiLifetime,
};

async function wire(changes: Partial<SwigPaymentTransactionInput> = {}) {
  const transaction = await buildSwigPaymentTransaction({
    ...payment,
    ...changes,
  });
  return getTransactionEncoder().encode(transaction);
}

function wireOf(
  instructions: Instruction[],
  { limits = SWIG_PAYMENT_LIMITS, payer = feePayer } = {},
): ReadonlyUint8Array {
  return getTransactionEncoder().encode(
    compileTransaction(
      pipe(
        createTransactionMessage({ version: 1 }),
        (message) => setTransactionMessageFeePayer(payer, message),
        (message) =>
          setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
        (message) => setTransactionMessageConfig(limits, message),
        (message) =>
          appendTransactionMessageInstructions(instructions, message),
      ),
    ),
  );
}

const extraInstruction: Instruction = {
  programAddress: address("11111111111111111111111111111111"),
  data: new Uint8Array([2, 0, 0, 0]),
};

describe("checkSwigPayment", () => {
  it("accepts the payment of the charge and returns it with our blockhash", async () => {
    const result = await checkSwigPayment(await wire(), expected);

    if (!result.ok) throw new Error(result.problem);
    const { slot, counter, assertion } = result.payment;
    expect({ slot, counter }).toEqual({ slot: SIGNED_SLOT, counter: 5 });
    expect(result.transaction).toEqual(
      await buildSwigPaymentTransaction({
        ...payment,
        sign: () => Promise.resolve(assertion),
        lifetime: apiLifetime,
      }),
    );
    expect(result.transaction.lifetimeConstraint).toEqual(apiLifetime);
    expect(result.transaction.signatures).toEqual({ [feePayer]: null });
  });

  it("accepts a browser that adds fields to the client data", async () => {
    const other = createSoftwarePasskey({ other_keys_can_be_added_here: "…" });
    const wallet = { ...payment.wallet, passkey: other.publicKey };

    expect(
      await checkSwigPayment(await wire({ wallet, sign: other.sign }), {
        ...expected,
        wallet,
      }),
    ).toMatchObject({ ok: true });
  });

  it("accepts Bitwarden's signature in a payment sent with Swig's other payload", async () => {
    const fixture = paymentSwigFixture;
    const real = {
      request: {
        recipient: fixture.recipient,
        amount: fixture.amount,
        splToken: fixture.token.mint,
        reference: fixture.reference,
      },
      wallet: fixture.wallet,
      token: fixture.token,
      feePayer: fixture.feePayer,
    };
    const bytes = await wire({
      ...real,
      slot: fixture.signedSlot,
      lifetime: { blockhash: fixture.blockhash, lastValidBlockHeight: 0n },
      sign: () => Promise.resolve(fixture.assertion),
    });

    expect(
      await checkSwigPayment(bytes, {
        ...real,
        currentSlot: fixture.landedSlot,
        lifetime: apiLifetime,
      }),
    ).toMatchObject({ ok: true });
  });

  it.each(swigDevnetPaymentFixtures)(
    "builds and accepts the payment that $passkey signed and landed on devnet",
    async ({ message, assertion, ...fixture }) => {
      const real = {
        request: {
          recipient: fixture.recipient,
          amount: fixture.amount,
          splToken: fixture.token.mint,
          reference: fixture.reference,
        },
        wallet: fixture.wallet,
        token: fixture.token,
        feePayer: fixture.feePayer,
      };
      const transaction = await buildSwigPaymentTransaction({
        ...real,
        slot: fixture.signedSlot,
        lifetime: { blockhash: fixture.blockhash, lastValidBlockHeight: 0n },
        sign: () => Promise.resolve(assertion),
      });

      expect(transaction.messageBytes).toEqual(message);
      expect(
        await checkSwigPayment(getTransactionEncoder().encode(transaction), {
          ...real,
          currentSlot: fixture.landedSlot,
          lifetime: apiLifetime,
        }),
      ).toMatchObject({ ok: true });
    },
  );

  it.each(passkeyPaymentFixtures)(
    "builds and accepts the payment signed by $passkey",
    async ({ assertion, signedSlot, message, ...fixture }) => {
      const transaction = await buildSwigPaymentTransaction({
        ...fixture,
        slot: signedSlot,
        lifetime: { blockhash: fixture.blockhash, lastValidBlockHeight: 0n },
        sign: () => Promise.resolve(assertion),
      });

      expect(transaction.messageBytes).toEqual(message);
      expect(
        await checkSwigPayment(getTransactionEncoder().encode(transaction), {
          ...fixture,
          currentSlot: signedSlot,
          lifetime: apiLifetime,
        }),
      ).toMatchObject({ ok: true });
    },
  );

  it.each<[string, Partial<SwigPaymentTransactionInput>]>([
    ["amount", { request: { ...payment.request, amount: 1_200_001n } }],
    [
      "recipient",
      { request: { ...payment.request, recipient: createReference() } },
    ],
    [
      "reference",
      { request: { ...payment.request, reference: [createReference()] } },
    ],
    ["wallet", { wallet: { ...payment.wallet, config: createReference() } }],
    [
      "passkey",
      {
        wallet: {
          ...payment.wallet,
          passkey: createSoftwarePasskey().publicKey,
        },
      },
    ],
    ["fee payer", { feePayer: createReference() }],
    [
      "token program",
      { token: { ...EURC, programAddress: TOKEN_2022_PROGRAM_ADDRESS } },
    ],
  ])("refuses another %s", async (_, changes) => {
    expect(await checkSwigPayment(await wire(changes), expected)).toEqual({
      ok: false,
      problem: "not-this-payment",
    });
  });

  it("refuses another mint", async () => {
    const token = { ...EURC, mint: createReference() };
    const bytes = await wire({
      token,
      request: { ...payment.request, splToken: token.mint },
    });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "not-this-payment",
    });
  });

  it("refuses another role", async () => {
    const [secp256r1, swig] = await buildSwigPaymentInstructions(payment);
    const data = new Uint8Array(swig.data ?? []);
    data[4] = 1;

    expect(
      await checkSwigPayment(wireOf([secp256r1, { ...swig, data }]), expected),
    ).toEqual({ ok: false, problem: "not-this-payment" });
  });

  it.each([
    ["before", (pair: Instruction[]) => [extraInstruction, ...pair]],
    ["between", ([a, b]: Instruction[]) => [a, extraInstruction, b]],
    ["after", (pair: Instruction[]) => [...pair, extraInstruction]],
  ])("refuses an extra instruction %s", async (_, add) => {
    const instructions = await buildSwigPaymentInstructions(payment);

    expect(
      await checkSwigPayment(wireOf(add(instructions)), expected),
    ).toMatchObject({ ok: false });
  });

  it("refuses other limits, which the fee payer would pay", async () => {
    const instructions = await buildSwigPaymentInstructions(payment);
    const bytes = wireOf(instructions, {
      limits: { ...SWIG_PAYMENT_LIMITS, computeUnitLimit: 1_400_000 },
    });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "not-this-payment",
    });
  });

  it("refuses the fee payer in an instruction, even if the charge has it", async () => {
    const request = { ...payment.request, reference: [feePayer] };

    expect(
      await checkSwigPayment(await wire({ request }), { ...expected, request }),
    ).toEqual({ ok: false, problem: "fee-payer-in-instruction" });
  });

  it.each([
    ["accepts the last valid slot", 2_000n, null],
    ["refuses it one slot later", 2_001n, "expired"],
    ["tells apart a slot that hasn't come", -1n, "not-yet-valid"],
  ])("%s", async (_, age, problem) => {
    const result = await checkSwigPayment(await wire(), {
      ...expected,
      currentSlot: SIGNED_SLOT + age,
    });

    expect(result.ok ? null : result.problem).toBe(problem);
  });

  it.each([
    ["already used", 5],
    ["for a later payment", 3],
  ])("refuses a signature %s", async (_, counter) => {
    expect(
      await checkSwigPayment(await wire(), {
        ...expected,
        wallet: { ...payment.wallet, counter },
      }),
    ).toEqual({ ok: false, problem: "wrong-counter" });
  });

  it("refuses the passkey's signature of another payment", async () => {
    const { sign } = payment;
    const bytes = await wire({ sign: () => sign(new Uint8Array(32)) });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "invalid-signature",
    });
  });

  it("refuses another passkey's signature", async () => {
    const bytes = await wire({ sign: createSoftwarePasskey().sign });

    expect(await checkSwigPayment(bytes, expected)).toEqual({
      ok: false,
      problem: "invalid-signature",
    });
  });

  it("refuses the creation of a passkey, which isn't an approval", async () => {
    const creating = createSoftwarePasskey({ type: "webauthn.create" });
    const wallet = { ...payment.wallet, passkey: creating.publicKey };

    expect(
      await checkSwigPayment(await wire({ wallet, sign: creating.sign }), {
        ...expected,
        wallet,
      }),
    ).toEqual({ ok: false, problem: "invalid-signature" });
  });

  it.each([
    ["nothing", 0x00],
    ["only presence", 0x01],
    ["only verification", 0x04],
  ])("refuses a passkey that confirms %s", async (_, flags) => {
    const other = createSoftwarePasskey({}, { flags });
    const wallet = { ...payment.wallet, passkey: other.publicKey };

    expect(
      await checkSwigPayment(await wire({ wallet, sign: other.sign }), {
        ...expected,
        wallet,
      }),
    ).toEqual({ ok: false, problem: "user-not-verified" });
  });

  it("refuses a blank signature and client data that isn't JSON", async () => {
    const blank = await wire({
      sign: async (challenge) => ({
        ...(await passkey.sign(challenge)),
        signature: new Uint8Array(64),
      }),
    });
    const notJson = await wire({
      sign: async (challenge) => ({
        ...(await passkey.sign(challenge)),
        clientDataJson: new Uint8Array([0xff]),
      }),
    });

    for (const bytes of [blank, notJson]) {
      expect(await checkSwigPayment(bytes, expected)).toEqual({
        ok: false,
        problem: "invalid-signature",
      });
    }
  });

  it("can't read anything that isn't a v1 pair with a passkey's answer", async () => {
    const web3AuthPayment = await buildPaymentTransaction({
      request: payment.request,
      feePayer,
      authority: payment.wallet.config,
      token: EURC,
      lifetime,
    });
    const [secp256r1, swig] = await buildSwigPaymentInstructions(payment);
    const cut = { ...swig, data: swig.data?.slice(0, 40) };

    for (const bytes of [
      new Uint8Array(),
      new Uint8Array(100).fill(0xff),
      getTransactionEncoder().encode(web3AuthPayment),
      wireOf([secp256r1]),
      wireOf([extraInstruction, extraInstruction]),
      wireOf([secp256r1, cut]),
    ]) {
      expect(await checkSwigPayment(bytes, expected)).toEqual({
        ok: false,
        problem: "unreadable",
      });
    }
  });
});

async function acceptedPayment() {
  const result = await checkSwigPayment(await wire(), expected);
  if (!result.ok) throw new Error(result.problem);
  return result.payment;
}

describe("rebuildSwigPayment", () => {
  const newer = {
    blockhash: blockhash("CktRuQ2mttgRGkXJtyksdKHjUdc2C4TgDzyB98oEzy8"),
    lastValidBlockHeight: 3_000n,
  };
  const { request, token } = payment;

  it("gives the same payment with another blockhash, even if the wallet's counter moved", async () => {
    const signed = await acceptedPayment();
    const wallet = { ...payment.wallet, counter: signed.counter };
    const again = await rebuildSwigPayment(signed, {
      request,
      token,
      feePayer,
      wallet,
      lifetime: newer,
    });

    expect(again.lifetimeConstraint).toEqual(newer);
    expect(
      await checkSwigPayment(getTransactionEncoder().encode(again), expected),
    ).toMatchObject({ ok: true });
  });

  it.each([
    ["charge", { request: { ...request, amount: 1n } }, {}],
    ["counter", {}, { counter: 6 }],
    ["slot", {}, { slot: SIGNED_SLOT + 1n }],
  ])("throws with another %s", async (_, input, signed) => {
    await expect(
      rebuildSwigPayment(
        { ...(await acceptedPayment()), ...signed },
        {
          request,
          token,
          feePayer,
          wallet: payment.wallet,
          lifetime: newer,
          ...input,
        },
      ),
    ).rejects.toThrow("The passkey didn't sign this payment");
  });
});
