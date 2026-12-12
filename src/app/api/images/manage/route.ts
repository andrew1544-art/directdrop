import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import { ShareError } from "@/lib/shares";

import {
    imageManagementSchema,
    deleteImageAsset,
} from "@/lib/image-management";

export async function POST(request:Request) {
    try {
        const access =
            await authorizeShareRequest(
                request,true
            );

        if (access.role!=="owner") {
            throw new ShareError(
                403,"Only workspace owners can delete images."
            );
        }

        const input = imageManagementSchema.safeParse(
            await readShareJson(request)
        );

        if (!input.success) {
            throw new ShareError(
                400,"Invalid image management request."
            );
        }

        const image = await deleteImageAsset(
            access.userId,
            access.workspaceId,
            input.data.imageId
        );

        return shareReply(200,{
            action:"delete",
            image,
        });

    } catch(error) {
        return shareFailure(error);
    }
}