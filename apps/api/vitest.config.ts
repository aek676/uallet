import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["varlock/auto-load"],
    // Those need a real Postgres: `test:integration`.
    exclude: [...configDefaults.exclude, "**/*.integration.test.ts"],
  },
});
