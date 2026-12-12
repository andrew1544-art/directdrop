import { describe, expect, it } from "vitest";
import { evaluateApproval } from "./approval-policy";

describe("artifact approval decision policy", () => {
    const valid = {
        integrity: "verified",
        scan: "clean",
        signature: "verified",
        publisherAuthorized: true,
        reviewAuthorized: true,
        evidenceCurrent: true,
    };

    it("evaluates complete evidence as eligible", () => {
        expect(evaluateApproval(valid)).toEqual({
            eligible: true,
            disposition: "eligible",
            reasons: [],
        });
    });

    it("blocks modified content", () => {
        expect(evaluateApproval({
            ...valid,
            integrity: "mismatch",
        }).disposition).toBe("blocked");
    });

    it("rejects unavailable integrity evidence", () => {
        expect(evaluateApproval({
            ...valid,
            integrity: "unavailable",
        }).eligible).toBe(false);
    });

    it("blocks detected threats", () => {
        expect(evaluateApproval({
            ...valid,
            scan: "infected",
        }).disposition).toBe("blocked");
    });

    it("rejects failed scans", () => {
        expect(evaluateApproval({
            ...valid,
            scan: "failed",
        }).eligible).toBe(false);
    });

    it("rejects pending scans", () => {
        expect(evaluateApproval({
            ...valid,
            scan: "pending",
        }).eligible).toBe(false);
    });

    it("rejects unsigned artifacts", () => {
        expect(evaluateApproval({
            ...valid,
            signature: "unsigned",
        }).eligible).toBe(false);
    });

    it("rejects untrusted signatures", () => {
        expect(evaluateApproval({
            ...valid,
            signature: "untrusted",
        }).eligible).toBe(false);
    });

    it("rejects pending signatures", () => {
        expect(evaluateApproval({
            ...valid,
            signature: "pending",
        }).eligible).toBe(false);
    });

    it("blocks invalid signatures", () => {
        expect(evaluateApproval({
            ...valid,
            signature: "invalid",
        }).disposition).toBe("blocked");
    });

    it("rejects unauthorized publishers", () => {
        expect(evaluateApproval({
            ...valid,
            publisherAuthorized: false,
        }).eligible).toBe(false);
    });

    it("rejects unauthorized reviews", () => {
        expect(evaluateApproval({
            ...valid,
            reviewAuthorized: false,
        }).eligible).toBe(false);
    });

    it("rejects stale verification evidence", () => {
        expect(evaluateApproval({
            ...valid,
            evidenceCurrent: false,
        }).eligible).toBe(false);
    });

    it("rejects missing evidence", () => {
        expect(
            evaluateApproval({}).eligible
        ).toBe(false);
    });

    it("rejects unexpected approval properties", () => {
        expect(evaluateApproval({
            ...valid,
            approved: true,
        }).eligible).toBe(false);
    });

    it("reports multiple failed requirements", () => {
        const result = evaluateApproval({
            ...valid,
            scan: "failed",
            signature: "unsigned",
            publisherAuthorized: false,
        });

        expect(result.eligible).toBe(false);
        expect(result.reasons).toHaveLength(3);
    });
});
import { evaluateSelfDistributionApproval } from "./approval-policy";

describe("evaluateSelfDistributionApproval", () => {
    it("approves unsigned EXE/DLL when integrity+scan clean", () => {
        expect(evaluateSelfDistributionApproval({
            integrity: "verified",
            scan: "clean",
            reviewAuthorized: true,
            evidenceCurrent: true,
        })).toMatchObject({ eligible: true, disposition: "eligible" });
    });

    it("blocks on infected scan", () => {
        expect(evaluateSelfDistributionApproval({
            integrity: "verified",
            scan: "infected",
            reviewAuthorized: true,
            evidenceCurrent: true,
        })).toMatchObject({ eligible: false, disposition: "blocked" });
    });

    it("quarantines on integrity mismatch", () => {
        expect(evaluateSelfDistributionApproval({
            integrity: "mismatch",
            scan: "clean",
            reviewAuthorized: true,
            evidenceCurrent: true,
        })).toMatchObject({ eligible: false, disposition: "blocked" });
    });

    it("rejects when review not authorized", () => {
        expect(evaluateSelfDistributionApproval({
            integrity: "verified",
            scan: "clean",
            reviewAuthorized: false,
            evidenceCurrent: true,
        })).toMatchObject({ eligible: false, disposition: "quarantined" });
    });
});
