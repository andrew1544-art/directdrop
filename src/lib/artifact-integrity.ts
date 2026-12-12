import { z } from "zod";
import { db } from "./db";
import {
    readPrivateObject,
    sha256,
} from "./storage";

export type IntegrityResult = {
    status: "verified" | "mismatch" | "unavailable";
    detail: string;
};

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
        return {
            status: "mismatch",
            detail: "Artifact size mismatch.",
        };
    }

    if (sha256(data) !== expectedHash) {
        return {
            status: "mismatch",
            detail: "Artifact SHA256 mismatch.",
        };
    }

    return {
        status: "verified",
        detail: "Artifact bytes match stored metadata.",
    };
}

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
        return {
            status: "unavailable",
            detail: "Artifact unavailable.",
        };
    }

    try {
        const result = await db.query(
            `SELECT
                a.object_key,
                a.size_bytes,
                a.sha256
             FROM artifacts a
             JOIN workspace_members m
               ON m.workspace_id=a.workspace_id
             JOIN users u
               ON u.id=m.user_id
             WHERE a.workspace_id=$1
               AND a.id=$2
               AND m.user_id=$3
               AND u.disabled=FALSE`,
            [workspaceId,artifactId,userId]
        );

        if (result.rowCount !== 1) {
            return {
                status: "unavailable",
                detail: "Artifact unavailable.",
            };
        }

        const artifact = result.rows[0];

        const data = await readPrivateObject(
            workspaceId,
            artifact.object_key
        );

        return verifyArtifactBytes(
            data,
            Number(artifact.size_bytes),
            artifact.sha256
        );

    } catch {
        return {
            status: "unavailable",
            detail: "Artifact integrity could not be verified.",
        };
    }
}