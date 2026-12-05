import { describe, expect, it } from "vitest";

import { EURC, PAYMENT_TOKEN, TOKEN_PROGRAM_ADDRESS } from "./config";

describe("config", () => {
  it("pays with EURC on the classic Token program for now", () => {
    expect(PAYMENT_TOKEN).toBe(EURC);
    expect(PAYMENT_TOKEN.programAddress).toBe(TOKEN_PROGRAM_ADDRESS);
  });
});
