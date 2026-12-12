import { z } from "zod";

export const approvalEvidenceSchema = z.object({
    integrity: z.enum([
        "verified",
        "mismatch",
        "unavailable"
    ]),
    scan: z.enum([
        "pending",
        "clean",
        "infected",
        "failed"
    ]),
    signature: z.enum([
        "pending",
        "verified",
        "unsigned",
        "invalid",
        "untrusted"
    ]),
    publisherAuthorized: z.boolean(),
    reviewAuthorized: z.boolean(),
    evidenceCurrent: z.boolean(),
}).strict();

export type ApprovalDecision = {
    eligible: boolean;
    disposition: "quarantined" | "blocked" | "eligible";
    reasons: string[];
};

export function evaluateApproval(
    rawEvidence: unknown
): ApprovalDecision {
    const parsed = approvalEvidenceSchema.safeParse(
        rawEvidence
    );

    if (!parsed.success) {
        return {
            eligible: false,
            disposition: "quarantined",
            reasons: ["INVALID_EVIDENCE"],
        };
    }

    const evidence = parsed.data;
    const reasons: string[] = [];

    if (evidence.integrity !== "verified") {
        reasons.push("INTEGRITY_NOT_VERIFIED");
    }

    if (evidence.scan !== "clean") {
        reasons.push("SCAN_NOT_CLEAN");
    }

    if (evidence.signature !== "verified") {
        reasons.push("SIGNATURE_NOT_VERIFIED");
    }

    if (!evidence.publisherAuthorized) {
        reasons.push("PUBLISHER_NOT_AUTHORIZED");
    }

    if (!evidence.reviewAuthorized) {
        reasons.push("REVIEW_NOT_AUTHORIZED");
    }

    if (!evidence.evidenceCurrent) {
        reasons.push("EVIDENCE_NOT_CURRENT");
    }

    const blocked =
        evidence.integrity === "mismatch" ||
        evidence.scan === "infected" ||
        evidence.signature === "invalid";

    if (reasons.length > 0) {
        return {
            eligible: false,
            disposition: blocked
                ? "blocked"
                : "quarantined",
            reasons,
        };
    }

    return {
        eligible: true,
        disposition: "eligible",
        reasons: [],
    };
}
export const selfDistributionEvidenceSchema = z.object({
    integrity: z.enum(["verified","mismatch","unavailable"]),
    scan: z.enum(["pending","clean","infected","failed","skipped"]),
    reviewAuthorized: z.boolean(),
    evidenceCurrent: z.boolean(),
}).strict();

export type SelfDistributionDecision = {
    eligible: boolean;
    disposition: "quarantined" | "blocked" | "eligible";
    reasons: string[];
};

export function evaluateSelfDistributionApproval(
    rawEvidence: unknown
): SelfDistributionDecision {
    const parsed = selfDistributionEvidenceSchema.safeParse(rawEvidence);

    if (!parsed.success) {
        return { eligible: false, disposition: "quarantined", reasons: ["INVALID_EVIDENCE"] };
    }

    const evidence = parsed.data;
    const reasons: string[] = [];

    if (evidence.integrity !== "verified") reasons.push("INTEGRITY_NOT_VERIFIED");
    if (
        evidence.scan !== "clean" &&
        !(evidence.scan === "skipped" &&
          process.env.HOSTED_SCANNING_DISABLED === "true")
    ) {
        reasons.push("SCAN_NOT_CLEAN");
    }
    if (!evidence.reviewAuthorized) reasons.push("REVIEW_NOT_AUTHORIZED");
    if (!evidence.evidenceCurrent) reasons.push("EVIDENCE_NOT_CURRENT");

    const blocked = evidence.integrity === "mismatch" || evidence.scan === "infected";

    if (reasons.length > 0) {
        return {
            eligible: false,
            disposition: blocked ? "blocked" : "quarantined",
            reasons,
        };
    }

    return { eligible: true, disposition: "eligible", reasons: [] };
}