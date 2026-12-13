import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "@/lib/access";
import { artifactAccess } from "@/lib/artifacts";
import { db } from "@/lib/db";
import { quarantineFile } from "@/lib/quarantine";
import { validateFilename, validateSize } from "@/lib/file-validation";
import { deletePrivateObject } from "@/lib/storage";

export const maxDuration = 60;

const headers = { "Cache-Control": "private, no-store" };
function reply(status: number, body: Record<string, unknown>) {
    return NextResponse.json(body, { status, headers });
}

const pairName = z.string().trim().min(1).max(120);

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
    let storedExe: { key: string; workspaceId: string } | null = null;
    let storedDll: { key: string; workspaceId: string } | null = null;

    try {
        const user = await currentUser();
        if (!user) return reply(401, { error: "Authentication required." });

        const configuredOrigin = new URL(process.env.APP_URL || "http://localhost:3000").origin;
        if (request.headers.get("origin") !== configuredOrigin) {
            return reply(403, { error: "Invalid request origin." });
        }

        const workspace = z.string().uuid().safeParse(
            new URL(request.url).searchParams.get("workspaceId")
        );
        if (!workspace.success) return reply(400, { error: "Invalid workspace." });

        const role = await artifactAccess(user.id, workspace.data);
        if (role !== "owner" && role !== "admin") {
            return reply(403, { error: "Upload permission denied." });
        }

        const contentType = request.headers.get("content-type") || "";
        if (!contentType.startsWith("multipart/form-data;")) {
            return reply(415, { error: "Multipart upload required." });
        }

        const configuredLimit = Number(process.env.MAX_UPLOAD_BYTES || "104857600");
        const requestLimit = Number.isSafeInteger(configuredLimit) && configuredLimit > 0 && configuredLimit <= 104857600
            ? configuredLimit
            : 104857600;
        // Two files + form fields; allow 2ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â the per-file limit for the request body.
        const totalLimit = requestLimit * 2 + 65536;

        const length = Number(request.headers.get("content-length"));
        if (!Number.isSafeInteger(length) || length <= 0 || length > totalLimit) {
            return reply(413, { error: "Invalid or oversized upload request." });
        }

        // Use Next.js's native FormData parser. The hand-rolled getReader()
        // loop gets "aborted" on serverless (Vercel edge closes the stream
        // mid-read). request.formData() handles it correctly.
        if (!request.body) {
            return reply(400, { error: "Missing upload body." });
        }

        let form: FormData;
        try {
            form = await request.formData();
        } catch (e) {
            return reply(400, {
                error: "Upload body could not be parsed. Try again.",
            });
        }

        const exeFiles = form.getAll("file_exe");
        const dllFiles = form.getAll("file_dll");
        const pairNameRaw = form.get("pair_name");

        if (exeFiles.length !== 1 || !(exeFiles[0] instanceof File)) {
            return reply(400, { error: "Exactly one EXE file is required." });
        }
        if (dllFiles.length !== 1 || !(dllFiles[0] instanceof File)) {
            return reply(400, { error: "Exactly one DLL file is required." });
        }
        if (typeof pairNameRaw !== "string") {
            return reply(400, { error: "Pair name is required." });
        }
        const nameCheck = pairName.safeParse(pairNameRaw);
        if (!nameCheck.success) {
            return reply(400, { error: "Invalid pair name (1ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã¢â‚¬Å“120 chars)." });
        }
        const pairNameValue = nameCheck.data;

        const exeFile = exeFiles[0] as File;
        const dllFile = dllFiles[0] as File;

        // Extension enforcement: EXE must be .exe, DLL must be .dll.
        let exeMeta, dllMeta;
        try {
            exeMeta = validateFilename(exeFile.name);
            if (exeMeta.extension !== ".exe") {
                return reply(400, { error: "EXE file must have .exe extension." });
            }
            dllMeta = validateFilename(dllFile.name);
            if (dllMeta.extension !== ".dll") {
                return reply(400, { error: "DLL file must have .dll extension." });
            }
            validateSize(exeFile.size);
            validateSize(dllFile.size);
        } catch {
            return reply(400, { error: "Invalid filename or file size." });
        }

        // ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ Step A: upload EXE (quarantine includes scan + verify) ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬
        const exeResult = await quarantineFile(
            workspace.data,
            exeFile.name,
            new Uint8Array(await exeFile.arrayBuffer()),
            contentTypeFor(exeFile.name)
        );
        storedExe = { key: exeResult.objectKey, workspaceId: workspace.data };

        const exeInsert = await db.query(
            `INSERT INTO artifacts
               (workspace_id, created_by, filename, object_key, content_type,
                size_bytes, sha256, signature_status, scan_status, distribution_status)
             SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
             FROM workspace_members m JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1 AND m.user_id=$2
               AND m.role IN ('owner','admin') AND u.disabled=FALSE
             RETURNING id, filename, size_bytes, sha256, signature_status,
                       scan_status, distribution_status, created_at`,
            [workspace.data, user.id, exeResult.filename, exeResult.objectKey,
             contentTypeFor(exeFile.name), exeResult.sizeBytes, exeResult.sha256,
             exeResult.signatureStatus, exeResult.scanStatus, exeResult.distributionStatus]
        );
        if (exeInsert.rowCount !== 1) {
            throw new Error("EXE artifact insert failed (authorization changed).");
        }
        const exeRow = exeInsert.rows[0];

        // ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ Step B: upload DLL. On failure, roll back EXE. ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬
        let dllResult;
        try {
            dllResult = await quarantineFile(
                workspace.data,
                dllFile.name,
                new Uint8Array(await dllFile.arrayBuffer()),
                contentTypeFor(dllFile.name)
            );
        } catch (e) {
            // Rollback EXE: delete S3 object then DB row.
            await deletePrivateObject(workspace.data, exeResult.objectKey).catch(() => {});
            await db.query(`DELETE FROM artifacts WHERE id = $1 AND workspace_id = $2`,
                [exeRow.id, workspace.data]).catch(() => {});
            throw e;
        }
        storedDll = { key: dllResult.objectKey, workspaceId: workspace.data };

        const dllInsert = await db.query(
            `INSERT INTO artifacts
               (workspace_id, created_by, filename, object_key, content_type,
                size_bytes, sha256, signature_status, scan_status, distribution_status)
             SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
             FROM workspace_members m JOIN users u ON u.id=m.user_id
             WHERE m.workspace_id=$1 AND m.user_id=$2
               AND m.role IN ('owner','admin') AND u.disabled=FALSE
             RETURNING id, filename, size_bytes, sha256, signature_status,
                       scan_status, distribution_status, created_at`,
            [workspace.data, user.id, dllResult.filename, dllResult.objectKey,
             contentTypeFor(dllFile.name), dllResult.sizeBytes, dllResult.sha256,
             dllResult.signatureStatus, dllResult.scanStatus, dllResult.distributionStatus]
        );
        if (dllInsert.rowCount !== 1) {
            await deletePrivateObject(workspace.data, dllResult.objectKey).catch(() => {});
            await deletePrivateObject(workspace.data, exeResult.objectKey).catch(() => {});
            await db.query(`DELETE FROM artifacts WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
                [workspace.data, [exeRow.id]]).catch(() => {});
            throw new Error("DLL artifact insert failed.");
        }
        const dllRow = dllInsert.rows[0];

        // ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ Step C: create pair. On failure, roll back both files. ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚ÂÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬
        let pairRow;
        try {
            const pairInsert = await db.query(
                `INSERT INTO artifact_pairs
                   (workspace_id, exe_artifact_id, dll_artifact_id, name, created_by)
                 VALUES ($1,$2,$3,$4,$5)
                 RETURNING id, workspace_id, name, exe_artifact_id, dll_artifact_id,
                           created_by, created_at`,
                [workspace.data, exeRow.id, dllRow.id, pairNameValue, user.id]
            );
            pairRow = pairInsert.rows[0];
        } catch (e) {
            const err = e as { code?: string };
            const message = err.code === "23505"
                ? "A pair with that name already exists."
                : "Pair creation failed.";
            await deletePrivateObject(workspace.data, dllResult.objectKey).catch(() => {});
            await deletePrivateObject(workspace.data, exeResult.objectKey).catch(() => {});
            await db.query(`DELETE FROM artifacts WHERE workspace_id = $1 AND id = ANY($2::uuid[])`,
                [workspace.data, [exeRow.id, dllRow.id]]).catch(() => {});
            return reply(err.code === "23505" ? 409 : 500, { error: message });
        }

        storedExe = null;
        storedDll = null;

        return reply(201, {
            pair: pairRow,
            exe: exeRow,
            dll: dllRow,
        });
    } catch (err) {
        console.error("UPLOAD_PAIR_ERROR", err instanceof Error
            ? { message: err.message, stack: err.stack, name: err.name } : err);
        if (storedExe) {
            await deletePrivateObject(storedExe.workspaceId, storedExe.key).catch(() => {});
        }
        if (storedDll) {
            await deletePrivateObject(storedDll.workspaceId, storedDll.key).catch(() => {});
        }
        return reply(500, { error: "Pair upload could not be completed." });
    }
}