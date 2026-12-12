import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { db } from "./db";
import {
    artifactAccess,
    listArtifacts,
} from "./artifacts";

describe("artifact inventory authorization", () => {
    it("rejects nonexistent workspace membership", async () => {
        const role = await artifactAccess(
            randomUUID(),
            randomUUID()
        );

        expect(role).toBeNull();
    });

    it("does not expose inventory to unrelated users", async () => {
        const result = await listArtifacts(
            randomUUID(),
            randomUUID()
        );

        expect(result).toEqual([]);
    });

    it("enforces workspace isolation with actual records", async () => {
        const user = randomUUID();
        const workspace = randomUUID();
        const unrelated = randomUUID();

        try {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                ) VALUES($1,$2,$3,$4)`,
                [
                    user,
                    user + "@example.invalid",
                    "disabled-test-credential",
                    "Inventory Acceptance"
                ]
            );

            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,$2,$3)`,
                [workspace, "Inventory Acceptance", workspace]
            );

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                ) VALUES($1,$2,'owner')`,
                [workspace,user]
            );

            await db.query(
                `INSERT INTO artifacts(
                    workspace_id,
                    created_by,
                    filename,
                    object_key,
                    content_type,
                    size_bytes,
                    sha256
                ) VALUES($1,$2,$3,$4,$5,$6,$7)`,
                [
                    workspace,
                    user,
                    "acceptance.txt",
                    "test/" + randomUUID(),
                    "application/octet-stream",
                    3,
                    "a".repeat(64)
                ]
            );

            expect(
                await artifactAccess(user,workspace)
            ).toBe("owner");

            const own = await listArtifacts(user,workspace);

            expect(own).toHaveLength(1);
            expect(own[0].filename).toBe("acceptance.txt");
            expect(own[0].distribution_status)
                .toBe("quarantined");

            expect(own[0]).not.toHaveProperty("object_key");

            expect(
                await listArtifacts(unrelated,workspace)
            ).toEqual([]);

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [user]
            );

            expect(
                await artifactAccess(user,workspace)
            ).toBeNull();

            expect(
                await listArtifacts(user,workspace)
            ).toEqual([]);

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