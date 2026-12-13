import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "@/lib/access";
import { artifactAccess } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { inspectPrivateObject, readPrivateObject, sha256, deletePrivateObject } from "@/lib/storage";
import { scanBuffer } from "@/lib/malware-scanner";

const headers = { "Cache-Control": "private, no-store" };
function reply(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, { status, headers });
}

const bodySchema = z.object({
    key: z.string().min(1),
    filename: z.string().min(1).max(180),
    contentType: z.string().min(1).max(128),
    // Client-computed SHA-256 of the uploaded bytes; server re-verifies by
    // re-reading the object from R2.
    sha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();

export async function POST(request: Request) {
    let storedWorkspace: string | null = null;
    let storedKey: string | null = null;

    try {
        const user = await currentUser();
        if (!user) return reply(401, { error: "Authentication required." });

        const expectedOrigin = new URL(process.env.APP_URL || "http://localhost:3000").origin;
        if (request.headers.get("origin") !== expectedOrigin) {
            return reply(403, { error: "Invalid request origin." });
        }

        const workspace = z.string().uuid().safeParse(new URL(request.url).searchParams.get("workspaceId"));
        if (!workspace.success) return reply(400, { error: "Invalid workspace." });

        const role = await artifactAccess(user.id, workspace.data);
        if (role !== "owner" && role !== "admin") {
            return reply(403, { error: "Upload permission denied." });
        }

        const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (type !== "application/json") return reply(415, { error: "JSON body required." });
        const raw = await request.json().catch(() => null);
        const parsed = bodySchema.safeParse(raw);
        if (!parsed.success) return reply(400, { error: "Invalid finalize request." });

        const { key, filename, contentType } = parsed.data;
        storedWorkspace = workspace.data;
        storedKey = key;

        // Verify the object exists in R2 and read it back to (a) compute the
        // real SHA-256 and (b) run the scan (skipped in demo mode).
        const head = await inspectPrivateObject(workspace.data, key).catch(() => null);
        if (!head) {
            return reply(400, { error: "Uploaded object not found in storage." });
        }
        const sizeBytes = Number(head.ContentLength ?? 0);
        if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) {
            return reply(400, { error: "Uploaded object has invalid size." });
        }

        const body = await readPrivateObject(workspace.data, key);
        const serverSha = sha256(body);
        if (parsed.data.sha256 && parsed.data.sha256 !== serverSha) {
            return reply(400, { error: "Uploaded file hash mismatch." });
        }

        const scan = await scanBuffer(body);
        const signatureStatus =
            filename.toLowerCase().endsWith(".exe") || filename.toLowerCase().endsWith(".dll")
                ? "unsigned" as const
                : "pending" as const;
        const distributionStatus =
            scan.status === "infected" ? "blocked" as const
            : scan.status === "clean" ? "approved" as const
            : scan.status === "skipped" && process.env.HOSTED_SCANNING_DISABLED === "true" ? "approved" as const
            : "quarantined" as const;

        const inserted = await db.query(
            `INSERT INTO artifacts
               (workspace_id, created_by, filename, object_key, content_type,
                size_bytes, sha256, signature_status, scan_status, distribution_status)
             SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
             FROM workspace_members m JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1 AND m.user_id=$2
               AND m.role IN ('owner','admin') AND u.disabled=FALSE
             RETURNING id, filename, size_bytes, sha256, signature_status,
                       scan_status, distribution_status, created_at`,
            [workspace.data, user.id, filename, key, contentType,
             sizeBytes, serverSha, signatureStatus, scan.status, distributionStatus]
        );
        if (inserted.rowCount !== 1) {
            await deletePrivateObject(workspace.data, key).catch(() => {});
            storedKey = null;
            return reply(403, { error: "Upload authorization changed." });
        }

        storedKey = null;
        return reply(201, { artifact: inserted.rows[0] });
    } catch (err) {
        console.error("FINALIZE_ERROR", err instanceof Error
            ? { message: err.message, stack: err.stack, name: err.name } : err);
        if (storedWorkspace && storedKey) {
            await deletePrivateObject(storedWorkspace, storedKey).catch(() => {});
        }
        return reply(500, { error: "Could not finalize upload." });
    }
}