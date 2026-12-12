import {
    authorizeShareRequest,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import {
    listTemplates,
    createTemplate,
} from "@/lib/templates";

import { ShareError } from "@/lib/shares";

const MAX_REQUEST_BYTES = 1048576;

async function readTemplateJson(request:Request) {
    const type = request.headers
        .get("content-type")
        ?.split(";")[0]
        .trim()
        .toLowerCase();

    if (type !== "application/json") {
        throw new ShareError(
            415,"JSON content required."
        );
    }

    const length = request.headers.get("content-length");

    if (length !== null) {
        const bytes = Number(length);

        if (
            !Number.isSafeInteger(bytes) ||
            bytes < 1 ||
            bytes > MAX_REQUEST_BYTES
        ) {
            throw new ShareError(
                413,"Template request too large."
            );
        }
    }

    if (!request.body) {
        throw new ShareError(
            400,"Request body required."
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

            if (total > MAX_REQUEST_BYTES) {
                await reader.cancel();

                throw new ShareError(
                    413,"Template request too large."
                );
            }

            chunks.push(Buffer.from(value));
        }
    } finally {
        reader.releaseLock();
    }

    try {
        return JSON.parse(
            Buffer.concat(chunks).toString("utf8")
        );
    } catch {
        throw new ShareError(
            400,"Malformed JSON."
        );
    }
}

export async function GET(request:Request) {
    try {
        const access = await authorizeShareRequest(
            request,false
        );

        const templates = await listTemplates(
            access.userId,
            access.workspaceId
        );

        return shareReply(200,{templates});

    } catch(error) {
        return shareFailure(error);
    }
}

export async function POST(request:Request) {
    try {
        const access = await authorizeShareRequest(
            request,true
        );

        const template = await createTemplate(
            access.userId,
            access.workspaceId,
            await readTemplateJson(request)
        );

        return shareReply(201,{template});

    } catch(error) {
        return shareFailure(error);
    }
}