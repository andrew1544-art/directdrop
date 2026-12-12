import { z } from "zod";

import {
    authorizeShareRequest,
    readShareJson,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import {
    listThemes,
    saveTheme,
} from "@/lib/themes";

import {
    themeInputSchema,
} from "@/lib/theme-validation";

import { ShareError } from "@/lib/shares";

export async function GET(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,false
        );

        const themes = await listThemes(
            access.userId,
            access.workspaceId
        );

        return shareReply(200,{themes});

    } catch (error) {
        return shareFailure(error);
    }
}

export async function POST(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,true
        );

        const theme = await saveTheme(
            access.userId,
            access.workspaceId,
            await readShareJson(request)
        );

        return shareReply(201,{theme});

    } catch (error) {
        return shareFailure(error);
    }
}

export async function PATCH(request: Request) {
    try {
        const access = await authorizeShareRequest(
            request,true
        );

        const parsed = z.object({
            themeId:z.string().uuid(),
            theme:themeInputSchema,
        }).strict().safeParse(
            await readShareJson(request)
        );

        if (!parsed.success) {
            throw new ShareError(
                400,
                "Invalid theme update."
            );
        }

        const theme = await saveTheme(
            access.userId,
            access.workspaceId,
            parsed.data.theme,
            parsed.data.themeId
        );

        return shareReply(200,{theme});

    } catch (error) {
        return shareFailure(error);
    }
}