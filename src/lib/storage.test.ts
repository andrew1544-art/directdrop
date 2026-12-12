import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import {
    storageKey,
    sha256,
    putPrivateObject,
    readPrivateObject,
    inspectPrivateObject,
    deletePrivateObject,
} from "./storage";

describe("private storage", () => {
    it("creates unique workspace scoped keys", () => {
        const workspace = randomUUID();

        const a = storageKey(workspace);
        const b = storageKey(workspace);

        expect(a).not.toBe(b);
        expect(a.startsWith(
            `workspaces/${workspace}/quarantine/`
        )).toBe(true);
    });

    it("rejects invalid workspace identifiers", () => {
        expect(() => storageKey("../invalid")).toThrow();
    });

    it("uploads, verifies and removes a harmless object", async () => {
        const workspace = randomUUID();
        const key = storageKey(workspace);
        const data = Buffer.from("Direct Drop acceptance test");

        try {
            await putPrivateObject(workspace, key, data);

            const metadata = await inspectPrivateObject(
                workspace,
                key
            );

            expect(metadata.ContentLength).toBe(data.length);
            expect(metadata.Metadata?.sha256).toBe(sha256(data));

            const received = await readPrivateObject(
                workspace,
                key
            );

            expect(Buffer.from(received)).toEqual(data);

            const anonymous = await fetch(
                `${process.env.S3_ENDPOINT}/${process.env.S3_BUCKET}/${key}`
            );

            expect([401, 403]).toContain(anonymous.status);

            await expect(
                readPrivateObject(randomUUID(), key)
            ).rejects.toThrow("Invalid workspace storage scope.");

            await expect(
                deletePrivateObject(randomUUID(), key)
            ).rejects.toThrow("Invalid workspace storage scope.");

        } finally {
            await deletePrivateObject(workspace, key);
        }
    }, 30000);
});