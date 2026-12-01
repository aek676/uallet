import { describe, expect, it } from "vitest";

import { addressSchema, signatureSchema } from "./schemas";

const ADDRESS = "DuYQKfdunafuUqS7h6gugadrAiprxwtwBZFZLAMk4A99";
const SIGNATURE =
  "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

describe("addressSchema", () => {
  it("accepts an address", () => {
    expect(addressSchema.safeParse(ADDRESS).data).toBe(ADDRESS);
  });

  it.each([["not an address"], [SIGNATURE], [""], [42], [null]])(
    "rejects %j",
    (value) => {
      expect(addressSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe("signatureSchema", () => {
  it("accepts a signature", () => {
    expect(signatureSchema.safeParse(SIGNATURE).data).toBe(SIGNATURE);
  });

  it.each([["not a signature"], [ADDRESS], [""], [42], [null]])(
    "rejects %j",
    (value) => {
      expect(signatureSchema.safeParse(value).success).toBe(false);
    },
  );
});
