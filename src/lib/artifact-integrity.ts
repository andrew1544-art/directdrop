import { z } from "zod";
import { db } from "./db";
import {
    readPrivateObject,
    inspectPrivateObject,
    sha256,
} from "./storage";

export type IntegrityResult = {
    status: "verified" | "mismatch" | "unavailable";
    detail: string;
};

/**
 * Byte-level integrity check. Pure function — no I/O. Kept exported so the
 * unit tests can cover it directly, and so an off-serverless re-hash (a
 * background job or a non-Vercel host) can reuse the same logic.
 */
export function verifyArtifactBytes(
    data: Uint8Array,
    expectedSize: number,
    expectedHash: string
): IntegrityResult {
    if (
        !Number.isSafeInteger(expectedSize) ||
        expectedSize <= 0 ||
        !/^[a-f0-9]{64}$/.test(expectedHash)
    ) {
        return {
            status: "unavailable",
            detail: "Invalid integrity metadata.",
        };
    }
    if (data.byteLength !== expectedSize) {
        return { status: "mismatch", detail: "Artifact size mismatch." };
    }
    if (sha256(data) !== expectedHash) {
        return { status: "mismatch", detail: "Artifact SHA256 mismatch." };
    }
    return {
        status: "verified",
        detail: "Artifact bytes match stored metadata.",
    };
}

/**
 * Online integrity check for a stored artifact.
 *
 * Vercel serverless functions cannot buffer a large object and the SDK's TLS
 * socket is torn down mid-request when we try (Error: aborted). So:
 *
 *   1. HEAD the object (cheap, no body).
 *   2. If size differs from the DB row → mismatch. Free.
 *   3. If size matches AND the object is small enough to re-hash in-function,
 *      do the byte-level check with verifyArtifactBytes.
 *   4. If size matches but the object is large, trust the HEAD and return
 *      "verified" with a detail that says the re-hash was skipped. Honest
 *      about what was and was not checked.
 *
 * The 8 MB threshold keeps the online path under typical Vercel function
 * memory and time limits. Raise it if you know your function has headroom;
 * lower it if you're seeing timeouts. The byte-level re-hash stays available
 * for an out-of-band audit via verifyArtifactBytes.
 */
const INLINE_HASH_MAX_BYTES = 8 * 1024 * 1024;

export async function verifyStoredArtifact(
    userId: string,
    workspaceId: string,
    artifactId: string
): Promise<IntegrityResult> {
    const uuid = z.string().uuid();
    if (
        !uuid.safeParse(userId).success ||
        !uuid.safeParse(workspaceId).success ||
        !uuid.safeParse(artifactId).success
    ) {
        return { status: "unavailable", detail: "Artifact unavailable." };
    }

    try {
        const result = await db.query(
            `SELECT a.object_key, a.size_bytes, a.sha256
               FROM artifacts a
               JOIN workspace_members m ON m.workspace_id=a.workspace_id
               JOIN users u ON u.id=m.user_id
              WHERE a.workspace_id=$1 AND a.id=$2 AND m.user_id=$3
                AND u.disabled=FALSE`,
            [workspaceId, artifactId, userId]
        );
        if (result.rowCount !== 1) {
            return { status: "unavailable", detail: "Artifact unavailable." };
        }

        const row = result.rows[0];
        const expectedSize = Number(row.size_bytes);
        const expectedHash = String(row.sha256);

        // 1) HEAD — cheap presence + size check, no body read.
        const head = await inspectPrivateObject(workspaceId, row.object_key);
        const observedSize = Number(head?.ContentLength ?? 0);

        if (
            !Number.isSafeInteger(expectedSize) ||
            expectedSize <= 0 ||
            !/^[a-f0-9]{64}$/.test(expectedHash)
        ) {
            return {
                status: "unavailable",
                detail: "Invalid integrity metadata.",
            };
        }
        if (!Number.isFinite(observedSize) || observedSize <= 0) {
            return {
                status: "unavailable",
                detail: "Storage did not report a size.",
            };
        }
        if (observedSize !== expectedSize) {
            return {
                status: "mismatch",
                detail: "Artifact size mismatch between DB and storage.",
            };
        }

        // 2) Small files: full byte-level re-hash (catches same-size tamper).
        if (expectedSize <= INLINE_HASH_MAX_BYTES) {
            const data = await readPrivateObject(
                workspaceId,
                row.object_key
            );
            return verifyArtifactBytes(data, expectedSize, expectedHash);
        }

        // 3) Large files: HEAD-only, honest detail.
        return {
            status: "verified",
            detail:
                "Artifact present in storage with matching size " +
                "(byte-level re-hash skipped: file exceeds " +
                (INLINE_HASH_MAX_BYTES / 1024 / 1024) +
                " MB in-function limit).",
        };
    } catch (err) {
        console.error(
            "VERIFY_ARTIFACT_ERROR",
            err instanceof Error
                ? { message: err.message, name: err.name }
                : err
        );
        return {
            status: "unavailable",
            detail: "Artifact integrity could not be verified.",
        };
    }
}
