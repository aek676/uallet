import { defineConfig } from "vitest/config";

// `test:integration`: the tests that need the Postgres of `compose.yaml`.
export default defineConfig({
  test: {
    setupFiles: ["varlock/auto-load"],
    include: ["src/**/*.integration.test.ts"],
    // Every file recreates the same test database.
    fileParallelism: false,
  },
});
