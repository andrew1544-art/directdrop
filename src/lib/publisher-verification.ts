import {
    createHash,
    createPublicKey,
    verify,
} from "node:crypto";

export type PublisherVerificationResult = {
    status: "verified" | "invalid" | "untrusted";
    fingerprint: string | null;
    detail: string;
};

export function verifyPublisherSignature(
    data: Uint8Array,
    signature: Uint8Array,
    publicKeyPem: string,
    trustedFingerprints: readonly string[]
): PublisherVerificationResult {

    if (
        data.byteLength === 0 ||
        data.byteLength > 3 * 1024 * 1024 ||
        signature.byteLength !== 64 ||
        publicKeyPem.length > 8192 ||
        !publicKeyPem.trim().startsWith(
            "-----BEGIN PUBLIC KEY-----"
        )
    ) {
        return {
            status: "invalid",
            fingerprint: null,
            detail: "Invalid verification input.",
        };
    }

    try {
        const key = createPublicKey(publicKeyPem);

        if (key.asymmetricKeyType !== "ed25519") {
            return {
                status: "invalid",
                fingerprint: null,
                detail: "Unsupported publisher key algorithm.",
            };
        }

        const encoded = key.export({
            type: "spki",
            format: "der",
        });

        const fingerprint = createHash("sha256")
            .update(encoded)
            .digest("hex");

        const valid = verify(
            null,
            data,
            key,
            signature
        );

        if (!valid) {
            return {
                status: "invalid",
                fingerprint,
                detail: "Cryptographic signature verification failed.",
            };
        }

        if (!trustedFingerprints.includes(fingerprint)) {
            return {
                status: "untrusted",
                fingerprint,
                detail: "Signature valid but publisher key is not trusted.",
            };
        }

        return {
            status: "verified",
            fingerprint,
            detail: "Signature verified against an authorized public key.",
        };

    } catch {
        return {
            status: "invalid",
            fingerprint: null,
            detail: "Publisher verification failed.",
        };
    }
}