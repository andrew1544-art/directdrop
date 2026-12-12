import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import { ShareError } from "@/lib/shares";

import {
    listLandingDesigns,
    saveLandingDesign,
    deleteLandingDesign,
    designManagementSchema,
} from "@/lib/landing-designs";

export async function GET(request:Request) {
    try {
        const access =
            await authorizeShareRequest(request,false);

        const designs = await listLandingDesigns(
            access.userId,
            access.workspaceId
        );

        return shareReply(200,{designs});

    } catch(error) {
        return shareFailure(error);
    }
}

export async function POST(request:Request) {
    try {
        const access =
            await authorizeShareRequest(request,true);

        const design = await saveLandingDesign(
            access.userId,
            access.workspaceId,
            await readShareJson(request)
        );

        return shareReply(201,{design});

    } catch(error) {
        return shareFailure(error);
    }
}

export async function PATCH(request:Request) {
    try {
        const access =
            await authorizeShareRequest(request,true);

        const parsed =
            designManagementSchema.safeParse(
                await readShareJson(request)
            );

        if (!parsed.success) {
            throw new ShareError(
                400,"Invalid design management request."
            );
        }

        const input = parsed.data;

        const design = input.action==="delete"
            ? await deleteLandingDesign(
                access.userId,
                access.workspaceId,
                input.designId
            )
            : await saveLandingDesign(
                access.userId,
                access.workspaceId,
                input.design,
                input.designId
            );

        return shareReply(200,{
            action:input.action,
            design,
        });

    } catch(error) {
        return shareFailure(error);
    }
}