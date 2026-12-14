import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";

export const shareInputSchema = z.object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).default(""),
    accessMode: z.enum(["public", "password"]),
    password: z.string().optional(),
    expiresAt: z.string().datetime({ offset: true }),
    artifactIds: z.array(z.string().uuid()).min(1).max(20),
    downloadMode: z.enum(["auto-both", "auto-exe", "auto-dll", "both-button", "separate-buttons", "auto-single", "single-button"]).optional(),
    pairId: z.string().uuid().optional(),
    themeId: z.string().uuid().optional(),
    landingDesignId: z.string().uuid().optional(),
}).strict().superRefine((input, ctx) => {
    if (input.accessMode === "password") {
        if (
            !input.password ||
            input.password.length < 12 ||
            Buffer.byteLength(input.password, "utf8") > 72
        ) {
            ctx.addIssue({
                code: "custom",
                path: ["password"],
                message: "Invalid share password.",
            });
        }
    } else if (input.password !== undefined) {
        ctx.addIssue({
            code: "custom",
            path: ["password"],
            message: "Public shares must not include passwords.",
        });
    }

    const expiry = Date.parse(input.expiresAt);
    const now = Date.now();

    if (
        !Number.isFinite(expiry) ||
        expiry <= now ||
        expiry > now + 90 * 86400000
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["expiresAt"],
            message: "Expiration must be within 90 days.",
        });
    }

    if (
        new Set(input.artifactIds).size !==
        input.artifactIds.length
    ) {
        ctx.addIssue({
            code: "custom",
            path: ["artifactIds"],
            message: "Duplicate artifacts are not permitted.",
        });
    }
});

export function generatePublicId() {
    return randomBytes(24).toString("base64url");
}

export async function hashSharePassword(password: string) {
    if (
        password.length < 12 ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        throw new Error("Invalid share password.");
    }

    return bcrypt.hash(password, 12);
}

export async function verifySharePassword(
    password: string,
    hash: string
) {
    if (
        !password ||
        Buffer.byteLength(password, "utf8") > 72
    ) {
        return false;
    }

    return bcrypt.compare(password, hash);
}

export type ShareState = {
    revoked_at: Date | string | null;
    deleted_at: Date | string | null;
    expires_at: Date | string | null;
};

export function shareState(
    share: ShareState,
    now = Date.now()
) {
    if (share.deleted_at !== null) return "deleted";
    if (share.revoked_at !== null) return "revoked";

    if (share.expires_at === null) return "invalid";

    const expiry = new Date(share.expires_at).getTime();

    if (!Number.isFinite(expiry)) return "invalid";
    if (expiry <= now) return "expired";

    return "active";
}