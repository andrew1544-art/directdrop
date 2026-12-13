import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "./access";
import { artifactAccess } from "./artifacts";
import { ShareError } from "./shares";

export function shareReply(
    status: number,
    body: Record<string, unknown>
) {
    return NextResponse.json(body, {
        status,
        headers: {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });
}

export function shareFailure(error: unknown) {
    if (error instanceof ShareError) {
        return shareReply(error.status, {
            error: error.message,
        });
    }

    // TEMPORARY (revert after diagnosis): surface the raw error message so
    // the browser Network tab shows exactly what failed. Remove before any
    // real launch — raw pg errors can leak schema/table names.
    const detail = error instanceof Error ? error.message : String(error);

    return shareReply(500, {
        error: "Share operation could not be completed.",
        detail,
    });
}

export async function authorizeShareRequest(
    request: Request,
    mutation: boolean
) {
    const user = await currentUser();

    if (!user) {
        throw new ShareError(
            401,
            "Authentication required."
        );
    }

    if (mutation) {
        const expectedOrigin = new URL(
            process.env.APP_URL ||
            "http://localhost:3000"
        ).origin;

        if (
            request.headers.get("origin") !== expectedOrigin
        ) {
            throw new ShareError(
                403,
                "Invalid request origin."
            );
        }
    }

    const workspace = z.string().uuid().safeParse(
        new URL(request.url).searchParams.get("workspaceId")
    );

    if (!workspace.success) {
        throw new ShareError(400, "Invalid workspace.");
    }

    const role = await artifactAccess(
        user.id,
        workspace.data
    );

    if (!role) {
        throw new ShareError(403, "Access denied.");
    }

    if (
        mutation &&
        role !== "owner" &&
        role !== "admin"
    ) {
        throw new ShareError(
            403,
            "Share management permission denied."
        );
    }

    return {
        userId: user.id as string,
        workspaceId: workspace.data,
        role,
    };
}

export async function readShareJson(request: Request) {
    const type = request.headers.get("content-type") || "";

    if (
        type.split(";")[0].trim().toLowerCase() !==
        "application/json"
    ) {
        throw new ShareError(415, "JSON body required.");
    }

    const limit = 16384;
    const length = request.headers.get("content-length");

    if (length !== null) {
        const bytes = Number(length);

        if (
            !Number.isSafeInteger(bytes) ||
            bytes < 1 ||
            bytes > limit
        ) {
            throw new ShareError(413, "Invalid request size.");
        }
    }

    if (!request.body) {
        throw new ShareError(400, "Request body required.");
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

                throw new ShareError(
                    413,
                    "Request body too large."
                );
            }

            chunks.push(part.value);
        }
    } finally {
        reader.releaseLock();
    }

    try {
        return JSON.parse(
            Buffer.concat(chunks).toString("utf8")
        ) as unknown;
    } catch {
        throw new ShareError(400, "Invalid JSON body.");
    }
}