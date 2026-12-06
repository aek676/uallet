import { describe } from "vitest";

import { createMemoryChargesRepository } from "#/routes/charges/testing/memory-repository";
import { chargesRepositoryContract } from "#/routes/charges/testing/repository-contract";

describe("the in-memory charges repository", () => {
  chargesRepositoryContract(() => {
    const repository = createMemoryChargesRepository();
    return Promise.resolve({
      repository,
      markPaid: (reference, paidSignature, paidAt) => {
        repository.markPaid(reference, paidSignature, paidAt);
        return Promise.resolve();
      },
    });
  });
});
