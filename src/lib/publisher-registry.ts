import { createHash, createPublicKey } from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { ShareError } from "./shares";

export const publisherInputSchema = z.object({
    publisherName: z.string().trim().min(1).max(160),
    publicKeyPem: z.string().trim().min(1).max(8192),
}).strict();

export function normalizePublisherKey(pem: string) {
    const normalized = pem.trim();

    if (
        normalized.length > 8192 ||
        !/^-----BEGIN PUBLIC KEY-----\s+[A-Za-z0-9+/=\s]+-----END PUBLIC KEY-----$/.test(normalized)
    ) {
        throw new ShareError(400,"Invalid public key.");
    }

    try {
        const key = createPublicKey(normalized);

        if (key.asymmetricKeyType !== "ed25519") {
            throw new Error("Unsupported key.");
        }

        const der = key.export({
            type: "spki",
            format: "der",
        });

        return {
            fingerprint: createHash("sha256")
                .update(der)
                .digest("hex"),

            publicKeyPem: key.export({
                type: "spki",
                format: "pem",
            }).toString(),
        };

    } catch {
        throw new ShareError(
            400,
            "A valid Ed25519 public key is required."
        );
    }
}

export async function listPublishers(
    userId: string,
    workspaceId: string
) {
    const result = await db.query(
        `SELECT
            p.id,
            p.publisher_name,
            p.fingerprint,
            p.algorithm,
            p.status,
            p.created_at,
            p.authorized_at,
            p.revoked_at
         FROM publisher_keys p
         JOIN workspace_members m
            ON m.workspace_id=p.workspace_id
         JOIN users u
            ON u.id=m.user_id
         WHERE p.workspace_id=$1
           AND m.user_id=$2
           AND u.disabled=FALSE
         ORDER BY p.created_at DESC
         LIMIT 100`,
        [workspaceId,userId]
    );

    return result.rows;
}

export async function registerPublisher(
    userId: string,
    workspaceId: string,
    rawInput: unknown
) {
    const parsed = publisherInputSchema.safeParse(rawInput);

    if (!parsed.success) {
        throw new ShareError(400,"Invalid publisher registration.");
    }

    const key = normalizePublisherKey(
        parsed.data.publicKeyPem
    );

    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const access = await client.query(
            `SELECT m.role
             FROM workspace_members m
             JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1
               AND m.user_id=$2
               AND m.role IN ('owner','admin')
               AND u.disabled=FALSE
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount !== 1) {
            throw new ShareError(403,"Access denied.");
        }

        const result = await client.query(
            `INSERT INTO publisher_keys(
                workspace_id,
                publisher_name,
                fingerprint,
                public_key_pem,
                created_by
             )
             VALUES($1,$2,$3,$4,$5)
             ON CONFLICT(workspace_id,fingerprint)
             DO NOTHING
             RETURNING
                id,
                publisher_name,
                fingerprint,
                algorithm,
                status,
                created_at`,
            [
                workspaceId,
                parsed.data.publisherName,
                key.fingerprint,
                key.publicKeyPem,
                userId,
            ]
        );

        if (result.rowCount !== 1) {
            throw new ShareError(
                409,
                "Publisher key already registered."
            );
        }

        const publisher = result.rows[0];

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,
                actor_id,
                action,
                outcome,
                metadata
             )
             VALUES($1,$2,'publisher.register','success',$3)`,
            [
                workspaceId,
                userId,
                JSON.stringify({
                    publisherId: publisher.id,
                    fingerprint: key.fingerprint,
                }),
            ]
        );

        await client.query("COMMIT");

        return publisher;

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export async function revokePublisher(
    userId: string,
    workspaceId: string,
    publisherId: string
) {
    const client = await db.connect();

    try {
        await client.query("BEGIN");

        const access = await client.query(
            `SELECT m.role
             FROM workspace_members m
             JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1
               AND m.user_id=$2
               AND m.role='owner'
               AND u.disabled=FALSE
             FOR SHARE OF m,u`,
            [workspaceId,userId]
        );

        if (access.rowCount !== 1) {
            throw new ShareError(
                403,
                "Workspace owner required."
            );
        }

        const result = await client.query(
            `UPDATE publisher_keys
             SET status='revoked',
                 revoked_by=$3,
                 revoked_at=NOW()
             WHERE workspace_id=$1
               AND id=$2
               AND status <> 'revoked'
             RETURNING
                id,
                publisher_name,
                fingerprint,
                status,
                revoked_at`,
            [workspaceId,publisherId,userId]
        );

        if (result.rowCount !== 1) {
            throw new ShareError(
                404,
                "Publisher unavailable or already revoked."
            );
        }

        await client.query(
            `INSERT INTO audit_events(
                workspace_id,
                actor_id,
                action,
                outcome,
                metadata
             )
             VALUES($1,$2,'publisher.revoke','success',$3)`,
            [
                workspaceId,
                userId,
                JSON.stringify({publisherId}),
            ]
        );

        await client.query("COMMIT");

        return result.rows[0];

    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}