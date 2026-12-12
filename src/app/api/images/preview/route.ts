import { z } from "zod";

import {
    authorizeShareRequest,
    shareFailure,
} from "@/lib/share-api";

import { ShareError } from "@/lib/shares";
import { readImageAsset } from "@/lib/image-assets";

export async function GET(request:Request) {
    try {
        const access =
            await authorizeShareRequest(
                request,false
            );

        const url = new URL(request.url);

        const parsed = z.string().uuid().safeParse(
            url.searchParams.get("imageId")
        );

        if (!parsed.success) {
            throw new ShareError(
                400,"Invalid image reference."
            );
        }

        const image = await readImageAsset(
            access.userId,
            access.workspaceId,
            parsed.data
        );

        return new Response(
            new Uint8Array(image.data),
            {
                status:200,
                headers:{
                    "Content-Type":"image/webp",
                    "Content-Length":String(
                        image.data.byteLength
                    ),
                    "Cache-Control":
                        "private, no-store, max-age=0",
                    "X-Content-Type-Options":
                        "nosniff",
                    "Cross-Origin-Resource-Policy":
                        "same-origin",
                    "X-Frame-Options":"DENY",
                    "Content-Security-Policy":
                        "default-src 'none'; sandbox",
                    "Content-Disposition":"inline",
                    "Referrer-Policy":"no-referrer",
                },
            }
        );

    } catch(error) {
        return shareFailure(error);
    }
}