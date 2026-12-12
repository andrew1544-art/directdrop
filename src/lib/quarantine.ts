import { inspectFile } from "./file-validation";
import {
    storageKey,
    putPrivateObject,
    readPrivateObject,
    deletePrivateObject,
    sha256,
} from "./storage";

import { scanBuffer } from "./malware-scanner";

export async function quarantineFile(
    workspaceId: string,
    filename: string,
    data: Uint8Array,
    contentType: string = "application/octet-stream"
) {
    const metadata = inspectFile(filename, data, contentType);
    const key = storageKey(workspaceId);

    await putPrivateObject(workspaceId, key, data);

    try {
        const stored = await readPrivateObject(
            workspaceId,
            key
        );

        if (
            stored.byteLength !== metadata.sizeBytes ||
            sha256(stored) !== metadata.sha256
        ) {
            throw new Error("Stored object integrity failure.");
        }

        const scan = await scanBuffer(stored);

        const signatureStatus =
            metadata.extension === ".exe" || metadata.extension === ".dll"
                ? "unsigned" as const
                : "pending" as const;

        const distributionStatus =
            scan.status === "infected"
                ? "blocked" as const
                : scan.status === "clean"
                    ? "approved" as const
                    : scan.status === "skipped" &&
                      process.env.HOSTED_SCANNING_DISABLED === "true"
                        ? "approved" as const
                        : "quarantined" as const;

        return {
            ...metadata,
            objectKey: key,
            scanStatus: scan.status,
            signatureStatus,
            distributionStatus,
        };

    } catch (error) {
        await deletePrivateObject(workspaceId, key);
        throw error;
    }
}