import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { db } from "./db";
import {
    createShare,
    listShares,
    changeShareState,
} from "./shares";

describe("persistent share authorization", () => {
    it("rejects invalid share configuration", async () => {
        await expect(
            createShare(randomUUID(),randomUUID(),{})
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rejects unauthorized share creation", async () => {
        await expect(
            createShare(randomUUID(),randomUUID(),{
                title: "Acceptance",
                accessMode: "public",
                expiresAt: new Date(
                    Date.now()+86400000
                ).toISOString(),
                artifactIds: [randomUUID()],
            })
        ).rejects.toMatchObject({ status: 403 });
    });

    it("returns no inventory for unrelated users", async () => {
        expect(
            await listShares(randomUUID(),randomUUID())
        ).toEqual([]);
    });

    it("rejects unauthorized revocation", async () => {
        await expect(
            changeShareState(
                randomUUID(),
                randomUUID(),
                randomUUID(),
                "revoke"
            )
        ).rejects.toMatchObject({ status: 403 });
    });

    it("prevents sharing quarantined artifacts", async () => {
        const user = randomUUID();
        const workspace = randomUUID();
        const artifact = randomUUID();

        try {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 ) VALUES($1,$2,$3,$4)`,
                [
                    user,
                    user+"@example.invalid",
                    "test-only",
                    "Share Acceptance"
                ]
            );

            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,$2,$3)`,
                [workspace,"Share Acceptance",workspace]
            );

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 ) VALUES($1,$2,'owner')`,
                [workspace,user]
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
                    "acceptance.txt",
                    "test/"+randomUUID(),
                    "text/plain",
                    3,
                    "a".repeat(64)
                ]
            );

            await expect(
                createShare(user,workspace,{
                    title: "Acceptance",
                    accessMode: "public",
                    expiresAt: new Date(
                        Date.now()+86400000
                    ).toISOString(),
                    artifactIds: [artifact],
                })
            ).rejects.toMatchObject({ status: 409 });

            expect(
                await listShares(user,workspace)
            ).toEqual([]);

            const records = await db.query(
                "SELECT id FROM shares WHERE workspace_id=$1",
                [workspace]
            );

            expect(records.rowCount).toBe(0);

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
    }, 15000);
});