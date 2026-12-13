import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

import {
    shareInputSchema,
    generatePublicId,
    hashSharePassword,
    verifySharePassword,
    shareState,
} from "./share-validation";

function validInput() {
    return {
        title: "Acceptance document",
        description: "Share validation test",
        accessMode: "password",
        password: "Acceptance-password-123",
        expiresAt: new Date(
            Date.now() + 86400000
        ).toISOString(),
        artifactIds: [randomUUID()],
    };
}

describe("share validation", () => {
    it("accepts valid password-protected input", () => {
        expect(
            shareInputSchema.safeParse(validInput()).success
        ).toBe(true);
    });

    it("accepts valid public input", () => {
        const input = validInput();

        expect(shareInputSchema.safeParse({
            ...input,
            accessMode: "public",
            password: undefined,
        }).success).toBe(true);
    });

    it("rejects missing passwords", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            password: undefined,
        }).success).toBe(false);
    });

    it("rejects weak passwords", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            password: "123",
        }).success).toBe(false);
    });

    it("rejects passwords on public shares", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            accessMode: "public",
        }).success).toBe(false);
    });

    it("rejects expired shares", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            expiresAt: new Date(
                Date.now() - 10000
            ).toISOString(),
        }).success).toBe(false);
    });

    it("rejects excessive expiration periods", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            expiresAt: new Date(
                Date.now() + 91 * 86400000
            ).toISOString(),
        }).success).toBe(false);
    });

    it("rejects duplicate artifact identifiers", () => {
        const id = randomUUID();

        expect(shareInputSchema.safeParse({
            ...validInput(),
            artifactIds: [id, id],
        }).success).toBe(false);
    });

    it("rejects empty artifact lists", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            artifactIds: [],
        }).success).toBe(false);
    });

    it("rejects unknown input properties", () => {
        expect(shareInputSchema.safeParse({
            ...validInput(),
            distributionStatus: "approved",
        }).success).toBe(false);
    });

    it("generates unique public identifiers", () => {
        const ids = Array.from(
            { length: 100 },
            () => generatePublicId()
        );

        expect(new Set(ids).size).toBe(100);

        for (const id of ids) {
            expect(id).toMatch(/^[A-Za-z0-9_-]{32}$/);
        }
    });

    it("hashes and verifies passwords", async () => {
        const password = "Acceptance-password-123";
        const hash = await hashSharePassword(password);

        expect(hash).not.toBe(password);

        expect(
            await verifySharePassword(password, hash)
        ).toBe(true);

        expect(
            await verifySharePassword("incorrect", hash)
        ).toBe(false);
    }, 15000);

    it("rejects oversized passwords", async () => {
        await expect(
            hashSharePassword("A".repeat(73))
        ).rejects.toThrow();
    });

    it("identifies active shares", () => {
        expect(shareState({
            revoked_at: null,
            deleted_at: null,
            expires_at: new Date(Date.now() + 60000),
        })).toBe("active");
    });

    it("identifies expired shares", () => {
        expect(shareState({
            revoked_at: null,
            deleted_at: null,
            expires_at: new Date(Date.now() - 1000),
        })).toBe("expired");
    });

    it("identifies revoked shares", () => {
        expect(shareState({
            revoked_at: new Date(),
            deleted_at: null,
            expires_at: new Date(Date.now() + 60000),
        })).toBe("revoked");
    });

    it("identifies deleted shares", () => {
        expect(shareState({
            revoked_at: null,
            deleted_at: new Date(),
            expires_at: new Date(Date.now() + 60000),
        })).toBe("deleted");
    });

    it("fails closed on missing expiration", () => {
        expect(shareState({
            revoked_at: null,
            deleted_at: null,
            expires_at: null,
        })).toBe("invalid");
    });

    it("fails closed on malformed expiration", () => {
        expect(shareState({
            revoked_at: null,
            deleted_at: null,
            expires_at: "invalid",
        })).toBe("invalid");
    });
});
describe("shareInputSchema: downloadMode", () => {
  const base = {
    title: "t",
    description: "",
    accessMode: "public" as const,
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    artifactIds: ["11111111-1111-4111-8111-111111111111"],
  };

  it("accepts auto-both", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "auto-both" });
    expect(r.success).toBe(true);
  });

  it("accepts auto-exe", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "auto-exe" });
    expect(r.success).toBe(true);
  });

  it("accepts auto-dll", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "auto-dll" });
    expect(r.success).toBe(true);
  });

  it("accepts both-button", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "both-button" });
    expect(r.success).toBe(true);
  });

  it("accepts separate-buttons", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "separate-buttons" });
    expect(r.success).toBe(true);
  });

  it("rejects legacy auto-first (backward-compat is landing-page only)", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "auto-first" });
    expect(r.success).toBe(false);
  });

  it("rejects legacy buttons (backward-compat is landing-page only)", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "buttons" });
    expect(r.success).toBe(false);
  });

  it("accepts missing downloadMode (backward compat)", () => {
    const r = shareInputSchema.safeParse(base);
    expect(r.success).toBe(true);
  });

  it("rejects unknown mode", () => {
    const r = shareInputSchema.safeParse({ ...base, downloadMode: "sideways" });
    expect(r.success).toBe(false);
  });
});