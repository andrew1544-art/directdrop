import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import { quarantineFile } from "./quarantine";
import {
    readPrivateObject,
    deletePrivateObject,
    sha256,
} from "./storage";

describe("quarantine service", () => {
    it("stores and scans a harmless file and approves it on clean scan", async () => {
        const workspace = randomUUID();
        const data = Buffer.from("Direct Drop acceptance document");

        const result = await quarantineFile(
            workspace,
            "acceptance.txt",
            data
        );

        try {
            expect(result.scanStatus).toBe("clean");
            expect(result.signatureStatus).toBe("pending");
            expect(result.distributionStatus).toBe("approved");
            expect(result.sha256).toBe(sha256(data));

            const stored = await readPrivateObject(
                workspace,
                result.objectKey
            );

            expect(Buffer.from(stored)).toEqual(data);

        } finally {
            await deletePrivateObject(
                workspace,
                result.objectKey
            );
        }
    }, 70000);

    it("preserves quarantine when scanning is unavailable", async () => {
        const workspace = randomUUID();
        const oldPort = process.env.CLAMAV_PORT;
        const oldTimeout = process.env.CLAMAV_TIMEOUT_MS;

        try {
            process.env.CLAMAV_PORT = "1";
            process.env.CLAMAV_TIMEOUT_MS = "2000";

            const result = await quarantineFile(
                workspace,
                "acceptance.txt",
                Buffer.from("Harmless scanner outage test")
            );

            try {
                expect(result.scanStatus).toBe("failed");
                expect(result.distributionStatus)
                    .toBe("quarantined");
            } finally {
                await deletePrivateObject(
                    workspace,
                    result.objectKey
                );
            }
        } finally {
            if (oldPort === undefined) {
                delete process.env.CLAMAV_PORT;
            } else {
                process.env.CLAMAV_PORT = oldPort;
            }

            if (oldTimeout === undefined) {
                delete process.env.CLAMAV_TIMEOUT_MS;
            } else {
                process.env.CLAMAV_TIMEOUT_MS = oldTimeout;
            }
        }
    }, 15000);

    it("rejects invalid filenames before storage", async () => {
        await expect(
            quarantineFile(
                randomUUID(),
                "../invalid.txt",
                Buffer.from("test")
            )
        ).rejects.toThrow();
    });

    it("rejects empty files before storage", async () => {
        await expect(
            quarantineFile(
                randomUUID(),
                "empty.txt",
                Buffer.alloc(0)
            )
        ).rejects.toThrow();
    });
});