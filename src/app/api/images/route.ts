import {
    authorizeShareRequest,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import { ShareError } from "@/lib/shares";

import {
    createImageAsset,
    listImageAssets,
} from "@/lib/image-assets";

import {
    MAX_IMAGE_BYTES,
} from "@/lib/image-validation";

const MAX_REQUEST_BYTES =
    MAX_IMAGE_BYTES + 65536;

async function readImageUpload(request:Request) {
    const contentType =
        request.headers.get("content-type") ?? "";

    if (
        !contentType.toLowerCase()
            .startsWith("multipart/form-data;")
    ) {
        throw new ShareError(
            415,"Multipart image upload required."
        );
    }

    const length = request.headers.get(
        "content-length"
    );

    if (length!==null) {
        const bytes = Number(length);

        if (
            !Number.isSafeInteger(bytes) ||
            bytes<1 ||
            bytes>MAX_REQUEST_BYTES
        ) {
            throw new ShareError(
                413,"Image upload exceeds size limit."
            );
        }
    }

    if (!request.body) {
        throw new ShareError(
            400,"Image upload required."
        );
    }

    const reader = request.body.getReader();

    const chunks:Buffer[] = [];
    let total = 0;

    try {
        while (true) {
            const {done,value} = await reader.read();

            if (done) break;

            total += value.byteLength;

            if (total>MAX_REQUEST_BYTES) {
                await reader.cancel();

                throw new ShareError(
                    413,"Image upload exceeds size limit."
                );
            }

            chunks.push(Buffer.from(value));
        }
    } finally {
        reader.releaseLock();
    }

    let form:FormData;

    try {
        form = await new Response(
            new Uint8Array(Buffer.concat(chunks)),
            {
                headers:{
                    "Content-Type":contentType,
                },
            }
        ).formData();
    } catch {
        throw new ShareError(
            400,"Malformed image upload."
        );
    }

    const entries = Array.from(form.entries());

    if (
        entries.length!==1 ||
        entries[0][0]!=="file" ||
        !(entries[0][1] instanceof File)
    ) {
        throw new ShareError(
            400,"Exactly one image file is required."
        );
    }

    const file = entries[0][1];

    if (
        file.size<1 ||
        file.size>MAX_IMAGE_BYTES
    ) {
        throw new ShareError(
            400,"Invalid image file size."
        );
    }

    return {
        filename:file.name,
        data:new Uint8Array(
            await file.arrayBuffer()
        ),
    };
}

export async function GET(request:Request) {
    try {
        const access =
            await authorizeShareRequest(
                request,false
            );

        const images = await listImageAssets(
            access.userId,
            access.workspaceId
        );

        return shareReply(200,{images});

    } catch(error) {
        return shareFailure(error);
    }
}

export async function POST(request:Request) {
    try {
        const access =
            await authorizeShareRequest(
                request,true
            );

        const upload =
            await readImageUpload(request);

        const image = await createImageAsset(
            access.userId,
            access.workspaceId,
            upload.filename,
            upload.data
        );

        return shareReply(201,{image});

    } catch(error) {
        return shareFailure(error);
    }
}