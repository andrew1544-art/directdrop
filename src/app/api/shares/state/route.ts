import { z } from "zod";

import {
    changeShareState,
    ShareError,
} from "@/lib/shares";

import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

const stateSchema = z.object({
    shareId: z.string().uuid(),
    action: z.enum(["revoke", "delete"]),
}).strict();

export async function POST(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,
            true
        );

        const input = stateSchema.safeParse(
            await readShareJson(request)
        );

        if (!input.success) {
            throw new ShareError(
                400,
                "Invalid share state request."
            );
        }

        const share = await changeShareState(
            access.userId,
            access.workspaceId,
            input.data.shareId,
            input.data.action
        );

        return shareReply(200, { share });

    } catch (error) {
        return shareFailure(error);
    }
}