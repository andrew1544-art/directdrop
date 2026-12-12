import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "@/lib/access";
import { artifactAccess } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { quarantineFile } from "@/lib/quarantine";
import {
    validateFilename,
    validateSize,
} from "@/lib/file-validation";
import { deletePrivateObject } from "@/lib/storage";

const headers = {
    "Cache-Control": "private, no-store",
};

function reply(
    status: number,
    body: Record<string, unknown>
) {
    return NextResponse.json(body, { status, headers });
}

export async function POST(request: Request) {
    let storedKey: string | null = null;
    let storedWorkspace: string | null = null;

    try {
        const user = await currentUser();

        if (!user) {
            return reply(401, {
                error: "Authentication required.",
            });
        }

        const configuredOrigin = new URL(
            process.env.APP_URL || "http://localhost:3000"
        ).origin;

        if (
            request.headers.get("origin") !== configuredOrigin
        ) {
            return reply(403, {
                error: "Invalid request origin.",
            });
        }

        const workspace = z.string().uuid().safeParse(
            new URL(request.url).searchParams.get("workspaceId")
        );

        if (!workspace.success) {
            return reply(400, {
                error: "Invalid workspace.",
            });
        }

        const role = await artifactAccess(
            user.id,
            workspace.data
        );

        if (role !== "owner" && role !== "admin") {
            return reply(403, {
                error: "Upload permission denied.",
            });
        }

        const contentType =
            request.headers.get("content-type") || "";

        if (!contentType.startsWith("multipart/form-data;")) {
            return reply(415, {
                error: "Multipart upload required.",
            });
        }

        // Conservative local HTTP request limit.
        const configuredLimit = Number(process.env.MAX_UPLOAD_BYTES || "104857600");
        const requestLimit = Number.isSafeInteger(configuredLimit) && configuredLimit > 0 && configuredLimit <= 104857600
            ? configuredLimit
            : 104857600;

        const length = Number(
            request.headers.get("content-length")
        );

        if (
            !Number.isSafeInteger(length) ||
            length <= 0 ||
            length > requestLimit
        ) {
            return reply(413, {
                error: "Invalid or oversized upload request.",
            });
        }

        if (!request.body) {
            return reply(400, {
                error: "Missing upload body.",
            });
        }

        const reader = request.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;

        try {
            while (true) {
                const part = await reader.read();

                if (part.done) break;

                received += part.value.byteLength;

                if (received > requestLimit) {
                    await reader.cancel();

                    return reply(413, {
                        error: "Upload request too large.",
                    });
                }

                chunks.push(part.value);
            }
        } finally {
            reader.releaseLock();
        }

        const body = Buffer.concat(chunks);

        const form = await new Response(body, {
            headers: {
                "Content-Type": contentType,
            },
        }).formData();

        const files = form.getAll("file");

        if (
            files.length !== 1 ||
            !(files[0] instanceof File)
        ) {
            return reply(400, {
                error: "Exactly one file is required.",
            });
        }

        const file = files[0];

        try {
            validateFilename(file.name);
            validateSize(file.size);
        } catch {
            return reply(400, {
                error: "Invalid filename or file size.",
            });
        } function contentTypeFor(name: string): string {
            const lower = name.toLowerCase();
            if (lower.endsWith(".exe") || lower.endsWith(".dll") ||
                lower.endsWith(".msi") || lower.endsWith(".msix")) {
                return "application/vnd.microsoft.portable-executable";
            }
            if (lower.endsWith(".zip")) return "application/zip";
            if (lower.endsWith(".pdf")) return "application/pdf";
            return "text/plain";
        }
const result = await quarantineFile(
            workspace.data,
            file.name,
            new Uint8Array(await file.arrayBuffer()),
            contentTypeFor(file.name)
        );

        storedKey = result.objectKey;
        storedWorkspace = workspace.data;

        const inserted = await db.query(
            `INSERT INTO artifacts (
                workspace_id,
                created_by,
                filename,
                object_key,
                content_type,
                size_bytes,
                sha256,
                signature_status,
                scan_status,
                distribution_status
            )
            SELECT
                $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
            FROM workspace_members m
            JOIN users u ON u.id=m.user_id
            WHERE m.workspace_id=$1
              AND m.user_id=$2
              AND m.role IN ('owner','admin')
              AND u.disabled=FALSE
            RETURNING
                id,
                filename,
                size_bytes,
                sha256,
                signature_status,
                scan_status,
                distribution_status,
                created_at`,
            [
                workspace.data,
                user.id,
                result.filename,
                result.objectKey,
                contentTypeFor(file.name),
                result.sizeBytes,
                result.sha256,
                result.signatureStatus,
                result.scanStatus,
                result.distributionStatus,
            ]
        );

        if (inserted.rowCount !== 1) {
            await deletePrivateObject(
                storedWorkspace,
                storedKey
            );

            storedKey = null;

            return reply(403, {
                error: "Upload authorization changed.",
            });
        }

        storedKey = null;

        return reply(201, {
            artifact: inserted.rows[0],
        });

    } catch (err) {
        // Client-aborted uploads surface as ERR_STREAM_PREMATURE_CLOSE; that is
        // a 400, not a 500. Keep the debug log for the real 500 cases.
        if (
            err &&
            typeof err === "object" &&
            "code" in err &&
            (err as { code?: unknown }).code === "ERR_STREAM_PREMATURE_CLOSE"
        ) {
            return reply(400, { error: "Upload interrupted." });
        }
        console.error("UPLOAD_ERROR_DEBUG", err instanceof Error ? { message: err.message, stack: err.stack, name: err.name } : err);
        if (storedKey && storedWorkspace) {
            try {
                await deletePrivateObject(
                    storedWorkspace,
                    storedKey
                );
            } catch {
                console.error(
                    "Quarantine object cleanup requires reconciliation."
                );
            }
        }

                    return reply(500, {
            error: "Upload could not be completed.",
        });
    }
}