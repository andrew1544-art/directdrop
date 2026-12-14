import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPresignedGetUrl } from "@/lib/storage";
import { getPublicShare, publicShareState, PublicShareError } from "@/lib/public-shares";
import { allowPublicRequest, clientIp, rateLimitedResponse } from "@/lib/public-rate-limit";

/**
 * Public file download for a share.
 *
 * Serves EXE and DLL by 302-redirecting to a short-lived presigned R2 URL.
 * The bytes never touch the Vercel function — required because serverless
 * responses are capped at ~4.5 MB, and real EXEs routinely exceed that.
 *
 * Filename comes from artifacts.filename, not a hardcoded literal. The
 * Content-Disposition is set by R2 via response-content-disposition in the
 * signed query (a 302 response header would not reach R2).
 */
const PRESIGN_EXPIRES_SECONDS = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const url = new URL(request.url);
    const which = (url.searchParams.get("file") || "").toLowerCase();
    if (which !== "exe" && which !== "dll" && which !== "single") {
      return NextResponse.json({ error: "Use ?file=exe, ?file=dll, or ?file=single." }, { status: 400 });
    }

    const share = await getPublicShare(id);
    const state = publicShareState(share);
    if (state !== "active") {
      return NextResponse.json({ state }, { status: state === "not_found" ? 404 : 410 });
    }

    {
      const limit = allowPublicRequest(clientIp(request), "download");
      if (!limit.allowed) return rateLimitedResponse(limit.retryAfterSeconds);
    }

    if (share.access_mode === "password") {
      return NextResponse.json(
        { error: "Password-protected shares are not yet supported." },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    const picked = which === "single" ? share.single : which === "exe" ? share.exe : share.dll;
    if (!picked) {
      return NextResponse.json({ error: `${which} not available for this share.` }, { status: 404 });
    }

    const artifact = (
      await db.query(
        `SELECT a.object_key, a.filename
           FROM artifacts a
           JOIN share_artifacts sa
             ON sa.workspace_id = a.workspace_id
            AND sa.artifact_id = a.id
          WHERE sa.workspace_id = $1
            AND sa.share_id = $2
            AND a.id = $3
          LIMIT 1`,
        [share.workspace_id, share.id, picked.id]
      )
    ).rows[0];

    if (!artifact) {
      return NextResponse.json({ error: "Artifact missing." }, { status: 404 });
    }

    const signedUrl = await getPresignedGetUrl(
      share.workspace_id,
      String(artifact.object_key),
      String(artifact.filename),
      PRESIGN_EXPIRES_SECONDS
    );

    return NextResponse.redirect(signedUrl, {
      status: 302,
      headers: {
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (error instanceof PublicShareError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("DOWNLOAD_ERROR", error instanceof Error
      ? { message: error.message, name: error.name } : error);
    return NextResponse.json({ error: "Download failed." }, { status: 500 });
  }
}