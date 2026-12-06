import { describe } from "vitest";

import { createMemoryChargesRepository } from "#/routes/charges/testing/memory-repository";
import { chargesRepositoryContract } from "#/routes/charges/testing/repository-contract";

describe("the in-memory charges repository", () => {
  chargesRepositoryContract(() =>
    Promise.resolve({ repository: createMemoryChargesRepository() }),
  );
});
