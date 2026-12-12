import { describe, expect, it } from "vitest";

import {
    createHash,
    generateKeyPairSync,
    sign,
} from "node:crypto";

import {
    verifyPublisherSignature,
} from "./publisher-verification";

const publisher = generateKeyPairSync("ed25519");
const unrelated = generateKeyPairSync("ed25519");

const publicPem = publisher.publicKey.export({
    type: "spki",
    format: "pem",
}).toString();

const unrelatedPem = unrelated.publicKey.export({
    type: "spki",
    format: "pem",
}).toString();

const fingerprint = createHash("sha256")
    .update(publisher.publicKey.export({
        type: "spki",
        format: "der",
    }))
    .digest("hex");

const data = Buffer.from(
    "Harmless Direct Drop publisher verification fixture."
);

const signature = sign(
    null,
    data,
    publisher.privateKey
);

describe("publisher signature verification", () => {

    it("verifies a genuine authorized signature", () => {
        const result = verifyPublisherSignature(
            data, signature, publicPem, [fingerprint]
        );

        expect(result.status).toBe("verified");
        expect(result.fingerprint).toBe(fingerprint);
    });

    it("rejects modified artifact bytes", () => {
        const changed = Buffer.from(data);
        changed[0] ^= 1;

        expect(verifyPublisherSignature(
            changed, signature, publicPem, [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects modified signatures", () => {
        const changed = Buffer.from(signature);
        changed[0] ^= 1;

        expect(verifyPublisherSignature(
            data, changed, publicPem, [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects an unrelated public key", () => {
        expect(verifyPublisherSignature(
            data, signature, unrelatedPem, [fingerprint]
        ).status).toBe("invalid");
    });

    it("distinguishes valid signatures from trusted publishers", () => {
        expect(verifyPublisherSignature(
            data, signature, publicPem, []
        ).status).toBe("untrusted");
    });

    it("rejects malformed public keys", () => {
        expect(verifyPublisherSignature(
            data, signature, "invalid", [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects empty artifacts", () => {
        expect(verifyPublisherSignature(
            Buffer.alloc(0),
            signature,
            publicPem,
            [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects empty signatures", () => {
        expect(verifyPublisherSignature(
            data,
            Buffer.alloc(0),
            publicPem,
            [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects oversized signatures", () => {
        expect(verifyPublisherSignature(
            data,
            Buffer.alloc(1024),
            publicPem,
            [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects oversized artifacts", () => {
        expect(verifyPublisherSignature(
            Buffer.alloc(3 * 1024 * 1024 + 1),
            signature,
            publicPem,
            [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects private key input", () => {
        const privatePem = publisher.privateKey.export({
            type: "pkcs8",
            format: "pem",
        }).toString();

        expect(verifyPublisherSignature(
            data,
            signature,
            privatePem,
            [fingerprint]
        ).status).toBe("invalid");
    });

    it("rejects unsupported key algorithms", () => {
        const rsa = generateKeyPairSync("rsa",{
            modulusLength:2048,
        });

        const pem = rsa.publicKey.export({
            type:"spki",
            format:"pem",
        }).toString();

        expect(verifyPublisherSignature(
            data,signature,pem,[fingerprint]
        ).status).toBe("invalid");
    });

});