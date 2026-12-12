import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { db } from "./db";

import {
    sha256,
    storageKey,
    putPrivateObject,
    deletePrivateObject,
} from "./storage";

import {
    verifyArtifactBytes,
    verifyStoredArtifact,
} from "./artifact-integrity";

describe("artifact integrity verification", () => {
    const original = Buffer.from(
        "Direct Drop integrity acceptance"
    );

    const digest = sha256(original);

    it("verifies unchanged bytes", () => {
        expect(
            verifyArtifactBytes(
                original,
                original.length,
                digest
            ).status
        ).toBe("verified");
    });

    it("rejects modified bytes of identical size", () => {
        const modified = Buffer.from(original);
        modified[0] ^= 1;

        expect(
            verifyArtifactBytes(
                modified,
                original.length,
                digest
            ).status
        ).toBe("mismatch");
    });

    it("rejects truncated content", () => {
        expect(
            verifyArtifactBytes(
                original.subarray(1),
                original.length,
                digest
            ).status
        ).toBe("mismatch");
    });

    it("rejects incorrect hash metadata", () => {
        expect(
            verifyArtifactBytes(
                original,
                original.length,
                "a".repeat(64)
            ).status
        ).toBe("mismatch");
    });

    it("rejects malformed hash metadata", () => {
        expect(
            verifyArtifactBytes(
                original,
                original.length,
                "invalid"
            ).status
        ).toBe("unavailable");
    });

    it("rejects invalid size metadata", () => {
        expect(
            verifyArtifactBytes(
                original,
                -1,
                digest
            ).status
        ).toBe("unavailable");
    });

    it("rejects nonexistent artifact records", async () => {
        const result = await verifyStoredArtifact(
            randomUUID(),
            randomUUID(),
            randomUUID()
        );

        expect(result.status).toBe("unavailable");
    });

    it("rejects invalid identifiers", async () => {
        const result = await verifyStoredArtifact(
            "invalid",
            randomUUID(),
            randomUUID()
        );

        expect(result.status).toBe("unavailable");
    });

    it("verifies actual private storage and detects modification", async () => {
        const user = randomUUID();
        const workspace = randomUUID();
        const artifact = randomUUID();
        const key = storageKey(workspace);

        try {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 ) VALUES($1,$2,$3,$4)`,
                [
                    user,
                    user+"@example.invalid",
                    "test-only",
                    "Integrity Acceptance"
                ]
            );

            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,$2,$3)`,
                [workspace,"Integrity Acceptance",workspace]
            );

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 ) VALUES($1,$2,'owner')`,
                [workspace,user]
            );

            await putPrivateObject(
                workspace,key,original
            );

            await db.query(
                `INSERT INTO artifacts(
                    id,workspace_id,created_by,
                    filename,object_key,content_type,
                    size_bytes,sha256
                 ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
                [
                    artifact,
                    workspace,
                    user,
                    "integrity-acceptance.txt",
                    key,
                    "text/plain",
                    original.length,
                    digest
                ]
            );

            expect(
                (await verifyStoredArtifact(
                    user,workspace,artifact
                )).status
            ).toBe("verified");

            expect(
                (await verifyStoredArtifact(
                    randomUUID(),workspace,artifact
                )).status
            ).toBe("unavailable");

            const modified = Buffer.from(original);
            modified[0] ^= 1;

            await putPrivateObject(
                workspace,key,modified
            );

            expect(
                (await verifyStoredArtifact(
                    user,workspace,artifact
                )).status
            ).toBe("mismatch");

            await deletePrivateObject(
                workspace,key
            );

            expect(
                (await verifyStoredArtifact(
                    user,workspace,artifact
                )).status
            ).toBe("unavailable");

            const record = await db.query(
                `SELECT distribution_status,signature_status
                 FROM artifacts WHERE id=$1`,
                [artifact]
            );

            expect(
                record.rows[0].distribution_status
            ).toBe("quarantined");

            expect(
                record.rows[0].signature_status
            ).toBe("pending");

        } finally {
            try {
                await deletePrivateObject(
                    workspace,key
                );
            } finally {
                await db.query(
                    "DELETE FROM artifacts WHERE workspace_id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM workspace_members WHERE workspace_id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM workspaces WHERE id=$1",
                    [workspace]
                );

                await db.query(
                    "DELETE FROM users WHERE id=$1",
                    [user]
                );
            }
        }
    },20000);
});