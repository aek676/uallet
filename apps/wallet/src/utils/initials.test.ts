import { describe, expect, it } from "vitest";

import { initials } from "#/utils/initials";

describe("initials", () => {
  it("takes the first letters of the first two words of a name", () => {
    expect(initials("Lucía García Pérez")).toBe("LG");
  });

  it("splits an email's local part on dots, dashes and underscores", () => {
    expect(initials("lucia.garcia@ual.es")).toBe("LG");
    expect(initials("ana_lopez@inlumine.ual.es")).toBe("AL");
  });

  it("keeps a letter outside the BMP whole", () => {
    expect(initials("𐐨 Smith")).toBe("𐐀S");
  });

  it("returns one letter for a single word, and nothing for nothing", () => {
    expect(initials("ana@ual.es")).toBe("A");
    expect(initials("")).toBe("");
  });
});
