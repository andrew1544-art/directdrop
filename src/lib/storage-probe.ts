import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";

export type StorageProbeInput = {
    endpoint: string;
    bucket: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
};

export class StorageProbeError extends Error {
    constructor(message: string, public readonly cause?: unknown) {
        super(message);
    }
}

/**
 * Real connectivity probe: PutObject -> GetObject -> DeleteObject on
 * __probe/<uuid>.txt. We deliberately do not require bucket-create perms,
 * and we check readback integrity so a "credentials work but data is
 * mangled" case (wrong content-type handling, bad TLS termination, etc.)
 * is caught before the config is saved.
 *
 * Kept out of the route so unit tests don't pull in next/server.
 */
export async function probeStorage(input: StorageProbeInput): Promise<void> {
    const s3 = new S3Client({
        endpoint: input.endpoint,
        region: input.region,
        forcePathStyle: input.forcePathStyle,
        credentials: {
            accessKeyId: input.accessKeyId,
            secretAccessKey: input.secretAccessKey,
        },
    });
    const probeKey = `__probe/${randomUUID()}.txt`;
    const probeBody = Buffer.from("directdrop-storage-probe", "utf8");

    try {
        await s3.send(new PutObjectCommand({
            Bucket: input.bucket, Key: probeKey, Body: probeBody,
            ContentType: "text/plain",
        }));
        const got = await s3.send(new GetObjectCommand({
            Bucket: input.bucket, Key: probeKey,
        }));
        const back = got.Body ? await got.Body.transformToByteArray() : new Uint8Array();
        if (Buffer.compare(Buffer.from(back), probeBody) !== 0) {
            throw new StorageProbeError(
                "Probe readback did not match; credentials work but data is being mangled."
            );
        }
        await s3.send(new DeleteObjectCommand({
            Bucket: input.bucket, Key: probeKey,
        }));
    } catch (e) {
        if (e instanceof StorageProbeError) throw e;
        const err = e as { name?: string; message?: string; $metadata?: { httpStatusCode?: number } };
        const detail = err?.name
            ? `${err.name}${err.$metadata?.httpStatusCode ? ` (HTTP ${err.$metadata.httpStatusCode})` : ""}: ${err.message ?? ""}`.trim()
            : (err?.message ?? "Unknown S3 error");
        throw new StorageProbeError(`Storage probe failed — ${detail}`, e);
    } finally {
        s3.destroy();
    }
}