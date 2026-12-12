import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return {
    test: {
      env,
      testTimeout: 20000,
      pool: "forks",
      poolOptions: { forks: { singleFork: true } },
    },
  };
});
