import { describe, expect, it } from "vitest";

import {
    isFreshScannerVersion,
    scannerIsFresh,
} from "./scanner-freshness";

const now = Date.parse("2026-12-12T12:00:00Z");

describe("scanner freshness enforcement", () => {
    it("accepts a current signature database", () => {
        expect(isFreshScannerVersion(
            "ClamAV 1.5.5/28209/Sat Dec 12 06:27:29 2026",
            now
        )).toBe(true);
    });

    it("rejects stale signature databases", () => {
        expect(isFreshScannerVersion(
            "ClamAV 1.5.5/28000/Tue Dec 1 06:00:00 2026",
            now
        )).toBe(false);
    });

    it("rejects malformed scanner responses", () => {
        expect(
            isFreshScannerVersion("PONG",now)
        ).toBe(false);
    });

    it("rejects missing database versions", () => {
        expect(isFreshScannerVersion(
            "ClamAV 1.5.5",
            now
        )).toBe(false);
    });

    it("rejects invalid timestamps", () => {
        expect(isFreshScannerVersion(
            "ClamAV 1.5.5/28209/invalid",
            now
        )).toBe(false);
    });

    it("rejects excessive future timestamps", () => {
        expect(isFreshScannerVersion(
            "ClamAV 1.5.5/28209/Sun Dec 13 06:00:00 2026",
            now
        )).toBe(false);
    });

    it("fails closed when the scanner is unavailable", async () => {
        expect(
            await scannerIsFresh(
                "127.0.0.1",1,2000
            )
        ).toBe(false);
    });

    it("verifies the active scanner database", async () => {
        expect(
            await scannerIsFresh(
                process.env.CLAMAV_HOST || "127.0.0.1",
                Number(process.env.CLAMAV_PORT || "19310"),
                10000
            )
        ).toBe(true);
    },15000);
});