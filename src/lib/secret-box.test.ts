import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { seal, unseal } from "./secret-box";

let originalSecret: string | undefined;

beforeAll(() => {
  originalSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = "test-secret-value-that-is-at-least-16-chars-long";
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = originalSecret;
});

describe("secret-box", () => {
  it("round-trips a plaintext string", () => {
    const pt = "minio_secret_key_example_/+==";
    const sealed = seal(pt);
    expect(sealed).not.toBe(pt);
    expect(unseal(sealed)).toBe(pt);
  });

  it("produces different ciphertext for identical plaintext (random IV)", () => {
    const a = seal("same");
    const b = seal("same");
    expect(a).not.toBe(b);
    expect(unseal(a)).toBe("same");
    expect(unseal(b)).toBe("same");
  });

  it("rejects a tampered ciphertext (GCM auth)", () => {
    const sealed = seal("secret");
    const raw = Buffer.from(sealed, "base64url");
    raw[raw.length - 1] ^= 0xff; // flip last byte
    const tampered = raw.toString("base64url");
    expect(() => unseal(tampered)).toThrow();
  });

  it("rejects when AUTH_SECRET changes (key derivation)", () => {
    const sealed = seal("rotate-me");
    process.env.AUTH_SECRET = "different-secret-also-16+-chars-long-here";
    expect(() => unseal(sealed)).toThrow();
    process.env.AUTH_SECRET = "test-secret-value-that-is-at-least-16-chars-long";
  });

  it("throws on seal when AUTH_SECRET missing", () => {
    const saved = process.env.AUTH_SECRET;
    delete process.env.AUTH_SECRET;
    expect(() => seal("x")).toThrow(/AUTH_SECRET/);
    process.env.AUTH_SECRET = saved;
  });
});