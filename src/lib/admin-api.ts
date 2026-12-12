import { NextResponse } from "next/server";

import { currentUser } from "./access";
import { db } from "./db";

export class AdminApiError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
    }
}

export function adminReply(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, {
        status,
        headers: {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });
}

export function adminFailure(error: unknown) {
    if (error instanceof AdminApiError) {
        return adminReply(error.status, { error: error.message });
    }
    console.error("ADMIN_API_ERROR", error instanceof Error
        ? { message: error.message, stack: error.stack, name: error.name }
        : error);
    return adminReply(500, { error: "Admin operation could not be completed." });
}

/**
 * Instance-level admin gate: caller must own or administer at least one
 * workspace. This is the right level for single-tenant self-hosted config
 * (storage credentials, etc.). Multi-tenant platform-admin would need a
 * separate flag; documented here so it isn't misused later.
 */
export async function authorizeInstanceAdmin(request: Request, mutation: boolean) {
    const user = await currentUser();
    if (!user) {
        throw new AdminApiError(401, "Authentication required.");
    }

    if (mutation) {
        const expectedOrigin = new URL(
            process.env.APP_URL || "http://localhost:3000"
        ).origin;
        if (request.headers.get("origin") !== expectedOrigin) {
            throw new AdminApiError(403, "Invalid request origin.");
        }
    }

    const result = await db.query(
        `SELECT 1
           FROM workspace_members m
          WHERE m.user_id = $1
            AND m.role IN ('owner','admin')
          LIMIT 1`,
        [user.id]
    );
    if (result.rowCount !== 1) {
        throw new AdminApiError(403, "Admin permission required.");
    }

    return { userId: String(user.id) };
}

export async function readAdminJson(request: Request) {
    const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (type !== "application/json") {
        throw new AdminApiError(415, "JSON body required.");
    }
    const limit = 16_384;
    const lengthHeader = request.headers.get("content-length");
    if (lengthHeader !== null) {
        const bytes = Number(lengthHeader);
        if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > limit) {
            throw new AdminApiError(413, "Invalid request size.");
        }
    }
    if (!request.body) {
        throw new AdminApiError(400, "Request body required.");
    }
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;
    try {
        while (true) {
            const part = await reader.read();
            if (part.done) break;
            received += part.value.byteLength;
            if (received > limit) {
                await reader.cancel();
                throw new AdminApiError(413, "Request body too large.");
            }
            chunks.push(part.value);
        }
    } finally {
        reader.releaseLock();
    }
    try {
        return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    } catch {
        throw new AdminApiError(400, "Invalid JSON body.");
    }
}