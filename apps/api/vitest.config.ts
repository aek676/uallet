import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["varlock/auto-load"],
    projects: [
      { test: { name: "unit", include: ["src/**/*.test.ts"] } },
      {
        test: {
          name: "integration",
          include: ["test/**/*.test.ts"],
          globalSetup: ["test/global-setup.ts"],
        },
      },
    ],
  },
});
