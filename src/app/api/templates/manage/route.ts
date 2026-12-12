import {
    authorizeShareRequest,
    shareReply,
    shareFailure,
} from "@/lib/share-api";

import { ShareError } from "@/lib/shares";
import { manageTemplate } from "@/lib/template-management";

const MAX_REQUEST_BYTES = 1048576;

async function readManagementRequest(request:Request) {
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
                413,"Request too large."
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
                    413,"Request too large."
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

export async function POST(request:Request) {
    try {
        const access = await authorizeShareRequest(
            request,true
        );

        const result = await manageTemplate(
            access.userId,
            access.workspaceId,
            await readManagementRequest(request)
        );

        return shareReply(200,result);

    } catch(error) {
        return shareFailure(error);
    }
}