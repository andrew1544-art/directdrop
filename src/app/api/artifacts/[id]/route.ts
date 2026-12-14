import {
    authorizeShareRequest,
    shareReply,
    shareFailure,
} from "@/lib/share-api";
import { ShareError } from "@/lib/shares";
import { deleteArtifact } from "@/lib/artifacts";

export async function DELETE(
    request: Request,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const access = await authorizeShareRequest(request, true);
        const { id } = await params;

        const result = await deleteArtifact(access.userId, access.workspaceId, id);
        return shareReply(200, {
            deleted: true,
            deletedShares: result.deletedShares,
        });
    } catch (error) {
        return shareFailure(error);
    }
}