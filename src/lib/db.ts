import { Pool } from "pg";

const globalDatabase = globalThis as unknown as {
    directdropPool?: Pool;
};

export const db =
    globalDatabase.directdropPool ??
    new Pool({
        connectionString: process.env.DATABASE_URL,
        max: 5,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 30000,
    });

if (process.env.NODE_ENV !== "production") {
    globalDatabase.directdropPool = db;
}