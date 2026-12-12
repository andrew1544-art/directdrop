import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { readPrivateObject } from "@/lib/storage";
import { getPublicShare, publicShareState, PublicShareError } from "@/lib/public-shares";
import { allowPublicRequest, clientIp, rateLimitedResponse } from "@/lib/public-rate-limit";

const PE_CONTENT_TYPE = "application/vnd.microsoft.portable-executable";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const url = new URL(request.url);
    const which = (url.searchParams.get("file") || "").toLowerCase();
    if (which !== "exe" && which !== "dll") {
      return NextResponse.json({ error: "Use ?file=exe or ?file=dll." }, { status: 400 });
    }

    const share = await getPublicShare(id);
    const state = publicShareState(share);
    if (state !== "active") {
      return NextResponse.json({ state }, { status: state === "not_found" ? 404 : 410 });
    }

    // Hard rate limit on the download API (protects S3 + DB).
    {
      const limit = allowPublicRequest(clientIp(request), "download");
      if (!limit.allowed) return rateLimitedResponse(limit.retryAfterSeconds);
    }

    // Password-protected shares are not yet supported (Block 3C, Option B).
    if (share.access_mode === "password") {
      return NextResponse.json(
        { error: "Password-protected shares are not yet supported." },
        { status: 403, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    const picked = which === "exe" ? share.exe : share.dll;
    if (!picked) {
      return NextResponse.json({ error: `${which} not available for this share.` }, { status: 404 });
    }

    const artifact = (
      await db.query(
        `SELECT a.object_key, a.content_type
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

    const body = await readPrivateObject(share.workspace_id, artifact.object_key);

    const filename = which === "exe" ? picked.filename : "libcurl.dll";

    return new Response(Buffer.from(body), {
      status: 200,
      headers: {
        "Content-Type": PE_CONTENT_TYPE,
        "Content-Disposition": `attachment; filename="${filename.replace(/"/g, "")}"`,
        "Content-Length": String(body.byteLength),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof PublicShareError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Download failed." }, { status: 500 });
  }
}