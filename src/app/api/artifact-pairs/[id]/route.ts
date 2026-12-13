import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/access";
import { artifactAccess } from "@/lib/artifacts";
import { getPair } from "@/lib/artifact-pairs";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const user = await currentUser();
        if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });

        const workspace = z.string().uuid().safeParse(new URL(request.url).searchParams.get("workspaceId"));
        if (!workspace.success) return NextResponse.json({ error: "Invalid workspace." }, { status: 400, headers });

        const { id } = await params;
        const pairId = z.string().uuid().safeParse(id);
        if (!pairId.success) return NextResponse.json({ error: "Invalid pair id." }, { status: 400, headers });

        const role = await artifactAccess(user.id, workspace.data);
        if (!role) return NextResponse.json({ error: "Access denied." }, { status: 403, headers });

        const pair = await getPair(workspace.data, pairId.data);
        if (!pair) return NextResponse.json({ error: "Pair not found." }, { status: 404, headers });
        return NextResponse.json({ pair }, { headers });
    } catch {
        return NextResponse.json({ error: "Could not load pair." }, { status: 500, headers });
    }
}