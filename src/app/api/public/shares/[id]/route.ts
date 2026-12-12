import { NextResponse } from "next/server";
import { allowPublicRequest, clientIp, rateLimitedResponse } from "@/lib/public-rate-limit";
import { getPublicShare, publicShareState, PublicShareError } from "@/lib/public-shares";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    {
      const limit = allowPublicRequest(clientIp(_request), "metadata");
      if (!limit.allowed) return rateLimitedResponse(limit.retryAfterSeconds);
    }
    const { id } = await params;
    const share = await getPublicShare(id);
    const state = publicShareState(share);
    if (state !== "active") {
      return NextResponse.json(
        { state },
        { status: state === "not_found" ? 404 : 410, headers: { "Cache-Control": "private, no-store" } }
      );
    }
    return NextResponse.json(
      {
        state,
        share: {
          public_id: share.public_id,
          title: share.title,
          description: share.description,
          access_mode: share.access_mode,
          expires_at: share.expires_at,
          theme: share.theme,
          exe: share.exe ? { filename: share.exe.filename, size_bytes: share.exe.size_bytes } : null,
          dll: share.dll ? { filename: share.dll.filename, size_bytes: share.dll.size_bytes } : null,
        },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    if (error instanceof PublicShareError) {
      return NextResponse.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ error: "Share lookup failed." }, { status: 500 });
  }
}