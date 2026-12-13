import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "@/lib/access";
import { artifactAccess } from "@/lib/artifacts";
import { storageKey, getPresignedPutUrl } from "@/lib/storage";
import { validateFilename, validateSize } from "@/lib/file-validation";

const headers = { "Cache-Control": "private, no-store" };
function reply(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, { status, headers });
}

const bodySchema = z.object({
    filename: z.string().min(1).max(180),
    size: z.number().int().positive(),
    contentType: z.string().min(1).max(128),
}).strict();

function contentTypeFor(name: string): string {
    const lower = name.toLowerCase();
    if (lower.endsWith(".exe") || lower.endsWith(".dll") ||
        lower.endsWith(".msi") || lower.endsWith(".msix")) {
        return "application/vnd.microsoft.portable-executable";
    }
    if (lower.endsWith(".zip")) return "application/zip";
    if (lower.endsWith(".pdf")) return "application/pdf";
    return "text/plain";
}

export async function POST(request: Request) {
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
        if (type !== "application/json") {
            return reply(415, { error: "JSON body required." });
        }
        const raw = await request.json().catch(() => null);
        const parsed = bodySchema.safeParse(raw);
        if (!parsed.success) {
            return reply(400, { error: "Invalid prepare request." });
        }

        // Reuse the same validation as the direct-upload route.
        let validated;
        try {
            validated = validateFilename(parsed.data.filename);
            validateSize(parsed.data.size);
        } catch {
            return reply(400, { error: "Invalid filename or file size." });
        }

        const key = storageKey(workspace.data);
        const ct = contentTypeFor(validated.filename);

        // expiresIn 10 minutes is enough for a single PUT; the finalize call
        // is what actually records the artifact.
        const uploadUrl = await getPresignedPutUrl(workspace.data, key, ct, 600);

        return reply(200, {
            uploadUrl,
            key,
            contentType: ct,
            filename: validated.filename,
            size: parsed.data.size,
        });
    } catch (err) {
        console.error("PREPARE_ERROR", err instanceof Error
            ? { message: err.message, stack: err.stack, name: err.name } : err);
        return reply(500, { error: "Could not prepare upload." });
    }
}