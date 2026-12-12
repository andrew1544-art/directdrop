import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "@/lib/access";
import {
    artifactAccess,
    listArtifacts,
} from "@/lib/artifacts";

export async function GET(request: Request) {
    const headers = {
        "Cache-Control": "private, no-store",
    };

    try {
        const user = await currentUser();

        if (!user) {
            return NextResponse.json(
                { error: "Authentication required." },
                { status: 401, headers }
            );
        }

        const workspace = z.string().uuid().safeParse(
            new URL(request.url).searchParams.get("workspaceId")
        );

        if (!workspace.success) {
            return NextResponse.json(
                { error: "Invalid workspace." },
                { status: 400, headers }
            );
        }

        const role = await artifactAccess(
            user.id,
            workspace.data
        );

        if (!role) {
            return NextResponse.json(
                { error: "Access denied." },
                { status: 403, headers }
            );
        }

        const artifacts = await listArtifacts(
            user.id,
            workspace.data
        );

        return NextResponse.json(
            { artifacts },
            { headers }
        );

    } catch {
        return NextResponse.json(
            { error: "Inventory unavailable." },
            { status: 500, headers }
        );
    }
}