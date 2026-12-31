import { describe } from "vitest";

import { createMemoryAccountsRepository } from "#/routes/accounts/testing/memory-repository";
import { accountsRepositoryContract } from "#/routes/accounts/testing/repository-contract";

describe("the in-memory accounts repository", () => {
  accountsRepositoryContract(() =>
    Promise.resolve({ repository: createMemoryAccountsRepository() }),
  );
});
