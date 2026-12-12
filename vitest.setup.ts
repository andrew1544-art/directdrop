// vitest.setup.ts — runs once per worker BEFORE any test file imports.
// Guarantees process.env has everything from .env.local.
import { config } from "dotenv";
import { resolve } from "node:path";

config({ path: resolve(process.cwd(), ".env.local"), override: true });
