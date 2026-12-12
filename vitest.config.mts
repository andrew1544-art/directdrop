import { defineConfig } from "vitest/config";
import { config } from "dotenv";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Load .env.local explicitly. `override: true` makes it win over anything
// the shell inherited (empty vars, etc.). Runs at config-eval time, BEFORE
// any test file is imported into a worker.
config({ path: resolve(process.cwd(), ".env.local"), override: true });

export default defineConfig({
  resolve: {
    alias: {
      // Mirror tsconfig.json "paths": { "@/*": ["./src/*"] }. Vitest does
      // not read tsconfig paths, so without this, tests cannot import via
      // "@/..." — Next.js handles it at build time, Vitest needs it here.
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    setupFiles: ["./vitest.setup.ts"],
    testTimeout: 20000,
    pool: "forks",
    // Playwright specs live under tests/e2e and are driven by `playwright test`,
    // not Vitest. Without this, Vitest tries to collect share-flow.spec.ts and
    // fails with "Playwright Test did not expect test() to be called here."
    exclude: [
      "node_modules/**",
      "dist/**",
      ".next/**",
      "tests/e2e/**",
    ],
  },
});