import { paraglideVitePlugin } from "@inlang/paraglide-js";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { varlockVitePlugin } from "@varlock/vite-integration";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { ENV } from "varlock/env";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    varlockVitePlugin(),
    paraglideVitePlugin({ project: "../../packages/i18n/project.inlang" }),
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      routesDirectory: "./src/app/routes",
      generatedRouteTree: "./src/app/route-tree.gen.ts",
      quoteStyle: "double",
      semicolons: true,
    }),
    react(),
    tailwindcss(),
  ],
  server: {
    port: 5175,
    strictPort: true,
    allowedHosts: [".opentunnel.xyz"],
    proxy: {
      "/api": {
        target: ENV.API_PUBLIC_URL,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
  test: {
    // `*.test.ts` run in Node, `*.test.tsx` in Chromium (Vitest Browser Mode).
    // Both projects inherit this file's plugins.
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        // Vite optimizes a dependency the first time a test imports it and
        // then reloads the page, which fails the run on a cold cache (CI).
        // Listing what the tests import avoids it: add the dependencies
        // Vitest reports ("optimized dependencies changed") when a test adds
        // one. Those that aren't the app's own go through the package that
        // imports them.
        optimizeDeps: {
          include: [
            "@repo/api-client > @elysiajs/eden/treaty2",
            "@repo/ui > @base-ui/react/button",
            "@repo/ui > class-variance-authority",
            "@repo/ui > cn",
            "@solana/kit",
            "@solana/react",
            "@tanstack/react-router",
            "lucide-react",
            "qrcode.react",
            "react",
            "react-dom",
            "react/jsx-dev-runtime",
            "react/jsx-runtime",
            "sonner",
            "varlock/env",
            "zod",
          ],
        },
        test: {
          name: "browser",
          include: ["src/**/*.test.tsx"],
          setupFiles: ["./src/testing/browser-setup.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
