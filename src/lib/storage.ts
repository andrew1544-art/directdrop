import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
    HeadObjectCommand,
} from "@aws-sdk/client-s3";

import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

const uuid = z.string().uuid();

function configuration() {
    return z.object({
        S3_ENDPOINT: z.string().url(),
        S3_REGION: z.string().min(1),
        S3_ACCESS_KEY_ID: z.string().min(1),
        S3_SECRET_ACCESS_KEY: z.string().min(1),
        S3_BUCKET: z.string().min(3),
    }).parse(process.env);
}

function client() {
    const config = configuration();

    return new S3Client({
        endpoint: config.S3_ENDPOINT,
        region: config.S3_REGION,
        forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
        credentials: {
            accessKeyId: config.S3_ACCESS_KEY_ID,
            secretAccessKey: config.S3_SECRET_ACCESS_KEY,
        },
    });
}

export function storageKey(workspaceId: string) {
    const id = uuid.parse(workspaceId);

    return `workspaces/${id}/quarantine/${randomUUID()}`;
}

function validateKey(workspaceId: string, key: string) {
    const id = uuid.parse(workspaceId);

    const prefix = `workspaces/${id}/quarantine/`;

    if (!key.startsWith(prefix)) {
        throw new Error("Invalid workspace storage scope.");
    }

    uuid.parse(key.slice(prefix.length));
}

export function sha256(data: Uint8Array) {
    return createHash("sha256").update(data).digest("hex");
}

export async function putPrivateObject(
    workspaceId: string,
    key: string,
    data: Uint8Array
) {
    validateKey(workspaceId, key);

    const s3 = client();

    try {
        await s3.send(new PutObjectCommand({
            Bucket: configuration().S3_BUCKET,
            Key: key,
            Body: data,
            ContentType: "application/octet-stream",
            Metadata: {
                sha256: sha256(data),
                workspace: workspaceId,
            },
        }));
    } finally {
        s3.destroy();
    }
}

export async function readPrivateObject(
    workspaceId: string,
    key: string
) {
    validateKey(workspaceId, key);

    const s3 = client();

    try {
        const response = await s3.send(new GetObjectCommand({
            Bucket: configuration().S3_BUCKET,
            Key: key,
        }));

        if (!response.Body) {
            throw new Error("Object body missing.");
        }

        return response.Body.transformToByteArray();
    } finally {
        s3.destroy();
    }
}

export async function inspectPrivateObject(
    workspaceId: string,
    key: string
) {
    validateKey(workspaceId, key);

    const s3 = client();

    try {
        return await s3.send(new HeadObjectCommand({
            Bucket: configuration().S3_BUCKET,
            Key: key,
        }));
    } finally {
        s3.destroy();
    }
}

export async function deletePrivateObject(
    workspaceId: string,
    key: string
) {
    validateKey(workspaceId, key);

    const s3 = client();

    try {
        await s3.send(new DeleteObjectCommand({
            Bucket: configuration().S3_BUCKET,
            Key: key,
        }));
    } finally {
        s3.destroy();
    }
}