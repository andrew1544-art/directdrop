import { describe, it, expect, beforeAll, afterAll } from "vitest";

// Demo-mode path: HOSTED_SCANNING_DISABLED=true must produce a "skipped"
// scan result without touching the network, quarantine must map that to
// "approved" (distribution_status), and STRICT approval must still reject
// "skipped". The strict-reject assertion is what proves demo mode cannot
// leak into a real-scanning deploy.

let originalFlag: string | undefined;

beforeAll(() => {
  originalFlag = process.env.HOSTED_SCANNING_DISABLED;
  process.env.HOSTED_SCANNING_DISABLED = "true";
});

afterAll(() => {
  if (originalFlag === undefined) delete process.env.HOSTED_SCANNING_DISABLED;
  else process.env.HOSTED_SCANNING_DISABLED = originalFlag;
});

describe("demo mode (HOSTED_SCANNING_DISABLED=true)", () => {
  it("scanBuffer returns 'skipped' without contacting the scanner", async () => {
    const { scanBuffer } = await import("./malware-scanner");
    const result = await scanBuffer(new Uint8Array([1, 2, 3]));
    expect(result.status).toBe("skipped");
  });

  it("evaluateSelfDistributionApproval accepts 'skipped' under the flag", async () => {
    const { evaluateSelfDistributionApproval } = await import("./approval-policy");
    const decision = evaluateSelfDistributionApproval({
      integrity: "verified",
      scan: "skipped",
      reviewAuthorized: true,
      evidenceCurrent: true,
    });
    expect(decision.eligible).toBe(true);
    expect(decision.disposition).toBe("eligible");
  });

  it("evaluateApproval (strict) still rejects 'skipped'", async () => {
    const { evaluateApproval } = await import("./approval-policy");
    const decision = evaluateApproval({
      integrity: "verified",
      scan: "skipped" as unknown as "clean",
      signature: "verified",
      publisherAuthorized: true,
      reviewAuthorized: true,
      evidenceCurrent: true,
    });
    expect(decision.eligible).toBe(false);
  });
});