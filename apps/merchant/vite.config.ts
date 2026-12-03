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
    api: { port: 51215 },
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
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
          // Projects inherit the root `api`, so this project's browser server
          // would also try 51215: give it Vitest's default browser port.
          api: { port: 23315 },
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
