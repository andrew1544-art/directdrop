import { z } from "zod";

import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import { verifyStoredArtifact } from "@/lib/artifact-integrity";
import { ShareError } from "@/lib/shares";

const requestSchema = z.object({
    artifactId: z.string().uuid(),
}).strict();

export async function POST(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,
            true
        );

        const input = requestSchema.safeParse(
            await readShareJson(request)
        );

        if (!input.success) {
            throw new ShareError(
                400,
                "Invalid verification request."
            );
        }

        const result = await verifyStoredArtifact(
            access.userId,
            access.workspaceId,
            input.data.artifactId
        );

        return shareReply(200, {
            artifactId: input.data.artifactId,
            integrity: result.status,
            detail: result.detail,
            publisherVerification: "not_evaluated",
            approvalChanged: false,
        });

    } catch (error) {
        return shareFailure(error);
    }
}