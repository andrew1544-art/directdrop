import {
    createShare,
    listShares,
} from "@/lib/shares";

import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

export async function GET(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,
            false
        );

        const shares = await listShares(
            access.userId,
            access.workspaceId
        );

        return shareReply(200, { shares });

    } catch (error) {
        return shareFailure(error);
    }
}

export async function POST(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,
            true
        );

        const input = await readShareJson(request);

        // Block 3C, Option B: password-protected shares are not yet supported
        // by the public landing/download routes, so refuse at the API boundary.
        // Keeps the DB free of unusable password rows and closes the hole even
        // if a caller bypasses the UI.
        if (
            input &&
            typeof input === "object" &&
            (input as { accessMode?: unknown }).accessMode === "password"
        ) {
            return shareReply(400, {
                error: "Password-protected shares are not yet supported.",
            });
        }

        const share = await createShare(
            access.userId,
            access.workspaceId,
            input
        );

        return shareReply(201, { share });

    } catch (error) {
        return shareFailure(error);
    }
}