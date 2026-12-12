import { defineConfig } from "vitest/config";
import { config } from "dotenv";
import { resolve } from "node:path";

// Load .env.local explicitly. `override: true` makes it win over anything
// the shell inherited (empty vars, etc.). Runs at config-eval time, BEFORE
// any test file is imported into a worker.
config({ path: resolve(process.cwd(), ".env.local"), override: true });

export default defineConfig({
  test: {
    setupFiles: ["./vitest.setup.ts"],
    testTimeout: 20000,
    pool: "forks",
    poolOptions: { forks: { singleFork: true } },
  },
});
