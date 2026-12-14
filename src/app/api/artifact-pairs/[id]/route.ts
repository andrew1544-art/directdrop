import {
    authorizeShareRequest,
    shareReply,
    shareFailure,
} from "@/lib/share-api";
import { ShareError } from "@/lib/shares";
import { deletePair } from "@/lib/artifact-pairs";

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const access = await authorizeShareRequest(request, true);
        const { id } = await params;

        const result = await deletePair(access.userId, access.workspaceId, id);
        return shareReply(200, {
            deleted: true,
            deletedShares: result.deletedShares,
        });
    } catch (error) {
        return shareFailure(error);
    }
}