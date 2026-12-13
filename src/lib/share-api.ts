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

    // Postgres constraint violations carry a `code` field. Surface the
    // actionable ones with a specific message and log them so Vercel
    // runtime logs show what actually went wrong. Everything else logs
    // the raw error and returns the generic message.
    if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        typeof (error as { code: unknown }).code === "string"
    ) {
        const pg = error as { code: string; message?: string; constraint?: string; detail?: string };
        console.error(
            "[shareFailure] PG error:",
            pg.code,
            pg.message,
            pg.constraint,
            pg.detail
        );
        if (pg.code === "23505") {
            return shareReply(409, {
                error: "A record with that name already exists. Choose a different name.",
            });
        }
        if (pg.code === "23503") {
            return shareReply(409, {
                error: "A referenced record is still in use and cannot be changed.",
            });
        }
        if (pg.code === "23502") {
            return shareReply(400, {
                error: "A required field is missing.",
            });
        }
        if (pg.code === "23514") {
            return shareReply(400, {
                error: "Data validation failed.",
            });
        }
    }

    console.error("[shareFailure] unhandled:", error);

    return shareReply(500, {
        error: "Share operation could not be completed.",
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