import { describe, it, expect, vi, beforeEach } from "vitest";

// Test the pure probe logic, not the route. The route is thin HTTP glue
// around this function; testing the function means we do not drag in
// next/server (which Vitest cannot resolve from next-auth's ESM entry).
// Route wiring is covered by the live smoke test after deploy.

let putOutcome: "ok" | "accessdenied" | "network" | "mangled" = "ok";
let getPayload = Buffer.from("directdrop-storage-probe", "utf8");

vi.mock("@aws-sdk/client-s3", async (orig) => {
  const actual = await orig<typeof import("@aws-sdk/client-s3")>();
  class FakeClient {
    constructor(_cfg: unknown) {}
    async send(cmd: { constructor: { name: string } }) {
      const n = cmd.constructor.name;
      if (n === "PutObjectCommand") {
        if (putOutcome === "accessdenied") {
          const e = new Error("Access Denied");
          (e as any).name = "AccessDenied";
          (e as any).$metadata = { httpStatusCode: 403 };
          throw e;
        }
        if (putOutcome === "network") {
          const e = new Error("getaddrinfo ENOTFOUND");
          (e as any).name = "Error";
          throw e;
        }
        return {};
      }
      if (n === "GetObjectCommand") {
        return { Body: { transformToByteArray: async () => new Uint8Array(getPayload) } };
      }
      if (n === "DeleteObjectCommand") return {};
      return {};
    }
    destroy() {}
  }
  return { ...actual, S3Client: FakeClient as unknown as typeof actual.S3Client };
});

const validInput = {
  endpoint: "https://test.r2.cloudflarestorage.com",
  bucket: "test-bucket",
  region: "auto",
  accessKeyId: "AKID",
  secretAccessKey: "SECRET",
  forcePathStyle: false,
};

beforeEach(() => {
  putOutcome = "ok";
  getPayload = Buffer.from("directdrop-storage-probe", "utf8");
});

describe("probeStorage", () => {
  it("resolves on successful Put/Get/Delete round-trip", async () => {
    const { probeStorage } = await import("./storage-probe");
    await expect(probeStorage(validInput)).resolves.toBeUndefined();
  });

  it("throws StorageProbeError with S3 name + HTTP code on AccessDenied", async () => {
    putOutcome = "accessdenied";
    const { probeStorage, StorageProbeError } = await import("./storage-probe");
    await expect(probeStorage(validInput)).rejects.toBeInstanceOf(StorageProbeError);
    await expect(probeStorage(validInput)).rejects.toThrow(/AccessDenied.*403/);
  });

  it("throws StorageProbeError on network error", async () => {
    putOutcome = "network";
    const { probeStorage, StorageProbeError } = await import("./storage-probe");
    await expect(probeStorage(validInput)).rejects.toBeInstanceOf(StorageProbeError);
    await expect(probeStorage(validInput)).rejects.toThrow(/probe failed/i);
  });

  it("rejects when readback does not match (mangled data)", async () => {
    getPayload = Buffer.from("WRONG", "utf8");
    const { probeStorage } = await import("./storage-probe");
    await expect(probeStorage(validInput)).rejects.toThrow(/readback did not match/);
  });
});