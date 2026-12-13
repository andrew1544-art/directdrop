import { NextResponse } from "next/server";
import { z } from "zod";
import { currentUser } from "@/lib/access";
import { artifactAccess } from "@/lib/artifacts";
import { listPairs, createPair, ArtifactPairError } from "@/lib/artifact-pairs";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
    try {
        const user = await currentUser();
        if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });

        const workspace = z.string().uuid().safeParse(new URL(request.url).searchParams.get("workspaceId"));
        if (!workspace.success) return NextResponse.json({ error: "Invalid workspace." }, { status: 400, headers });

        const role = await artifactAccess(user.id, workspace.data);
        if (!role) return NextResponse.json({ error: "Access denied." }, { status: 403, headers });

        const pairs = await listPairs(user.id, workspace.data);
        return NextResponse.json({ pairs }, { headers });
    } catch (error) {
        if (error instanceof ArtifactPairError) {
            return NextResponse.json({ error: error.message }, { status: error.status, headers });
        }
        return NextResponse.json({ error: "Could not load pairs." }, { status: 500, headers });
    }
}

export async function POST(request: Request) {
    try {
        const user = await currentUser();
        if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401, headers });

        const expectedOrigin = new URL(process.env.APP_URL || "http://localhost:3000").origin;
        if (request.headers.get("origin") !== expectedOrigin) {
            return NextResponse.json({ error: "Invalid request origin." }, { status: 403, headers });
        }

        const workspace = z.string().uuid().safeParse(new URL(request.url).searchParams.get("workspaceId"));
        if (!workspace.success) return NextResponse.json({ error: "Invalid workspace." }, { status: 400, headers });

        const role = await artifactAccess(user.id, workspace.data);
        if (role !== "owner" && role !== "admin") {
            return NextResponse.json({ error: "Pair management permission denied." }, { status: 403, headers });
        }

        const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
        if (type !== "application/json") {
            return NextResponse.json({ error: "JSON body required." }, { status: 415, headers });
        }
        const body = await request.json().catch(() => null) as
            | { name?: unknown; exeArtifactId?: unknown; dllArtifactId?: unknown }
            | null;
        if (!body || typeof body.name !== "string" ||
            typeof body.exeArtifactId !== "string" || typeof body.dllArtifactId !== "string") {
            return NextResponse.json({ error: "name, exeArtifactId, dllArtifactId required." }, { status: 400, headers });
        }

        const pair = await createPair(user.id, workspace.data, {
            name: body.name,
            exeArtifactId: body.exeArtifactId,
            dllArtifactId: body.dllArtifactId,
        });
        return NextResponse.json({ pair }, { status: 201, headers });
    } catch (error) {
        if (error instanceof ArtifactPairError) {
            return NextResponse.json({ error: error.message }, { status: error.status, headers });
        }
        return NextResponse.json({ error: "Could not create pair." }, { status: 500, headers });
    }
}