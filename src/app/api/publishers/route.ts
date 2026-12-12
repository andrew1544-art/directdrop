import { z } from "zod";

import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import {
    listPublishers,
    registerPublisher,
    revokePublisher,
} from "@/lib/publisher-registry";

import { ShareError } from "@/lib/shares";

export async function GET(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,false
        );

        const publishers = await listPublishers(
            access.userId,
            access.workspaceId
        );

        return shareReply(200,{publishers});

    } catch (error) {
        return shareFailure(error);
    }
}

export async function POST(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,true
        );

        const input = await readShareJson(request);

        const publisher = await registerPublisher(
            access.userId,
            access.workspaceId,
            input
        );

        return shareReply(201,{publisher});

    } catch (error) {
        return shareFailure(error);
    }
}

export async function PATCH(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,true
        );

        const input = z.object({
            publisherId: z.string().uuid(),
            action: z.literal("revoke"),
        }).strict().safeParse(
            await readShareJson(request)
        );

        if (!input.success) {
            throw new ShareError(
                400,
                "Invalid publisher state request."
            );
        }

        const publisher = await revokePublisher(
            access.userId,
            access.workspaceId,
            input.data.publisherId
        );

        return shareReply(200,{publisher});

    } catch (error) {
        return shareFailure(error);
    }
}