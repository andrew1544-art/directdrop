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