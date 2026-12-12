import { describe, expect, it } from "vitest";
import { scanBuffer } from "./malware-scanner";

describe("scanner security acceptance", () => {
    it("detects the standard harmless EICAR antivirus test signature", async () => {
        const signature = [
            "X5O!P%@AP[4",
            "\\PZX54(P^)7CC)7}",
            "$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
        ].join("");

        const result = await scanBuffer(
            Buffer.from(signature, "ascii")
        );

        expect(result.status).toBe("infected");
    }, 15000);

    it("accepts ordinary harmless text", async () => {
        const result = await scanBuffer(
            Buffer.from("Direct Drop security acceptance.")
        );

        expect(result.status).toBe("clean");
    }, 15000);

    it("rejects invalid scanner configuration", async () => {
        const original = process.env.CLAMAV_PORT;

        try {
            process.env.CLAMAV_PORT = "invalid";

            const result = await scanBuffer(
                Buffer.from("Harmless acceptance")
            );

            expect(result.status).toBe("failed");
        } finally {
            if (original === undefined) {
                delete process.env.CLAMAV_PORT;
            } else {
                process.env.CLAMAV_PORT = original;
            }
        }
    });
});