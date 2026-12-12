import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * AES-256-GCM at-rest encryption for small secrets (S3 credentials, etc.).
 *
 * Key derivation: scrypt(AUTH_SECRET, static-salt, 32 bytes). AUTH_SECRET is
 * already required for NextAuth; reusing it means self-hosters don't need to
 * learn a new env var. If AUTH_SECRET rotates, previously-stored secrets
 * become undecryptable — that is intentional (and the panel surfaces a
 * "storage credentials unreadable, re-enter them" error).
 *
 * Wire format (base64url):  [1-byte version=1][12-byte IV][16-byte tag][ciphertext]
 * The version byte lets us rotate cipher/KDF later without ambiguity.
 */

const VERSION = 1;
const SALT = "directdrop.secret-box.v1";
const IV_LEN = 12;
const TAG_LEN = 16;
const KEY_LEN = 32;

function getKey(): Buffer {
    const secret = process.env.AUTH_SECRET;
    if (!secret || secret.length < 16) {
        throw new Error("AUTH_SECRET is required to store encrypted secrets.");
    }
    return scryptSync(secret, SALT, KEY_LEN);
}

export function seal(plaintext: string): string {
    if (typeof plaintext !== "string" || plaintext.length === 0) {
        throw new Error("secret-box.seal: plaintext required");
    }
    const key = getKey();
    const iv = randomBytes(IV_LEN);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    const out = Buffer.concat([Buffer.from([VERSION]), iv, tag, ct]);
    return out.toString("base64url");
}

export function unseal(sealed: string): string {
    if (typeof sealed !== "string" || sealed.length === 0) {
        throw new Error("secret-box.unseal: sealed value required");
    }
    const raw = Buffer.from(sealed, "base64url");
    if (raw.length < 1 + IV_LEN + TAG_LEN) {
        throw new Error("secret-box.unseal: value too short");
    }
    const version = raw[0];
    if (version !== VERSION) {
        throw new Error("secret-box.unseal: unsupported version");
    }
    const iv = raw.subarray(1, 1 + IV_LEN);
    const tag = raw.subarray(1 + IV_LEN, 1 + IV_LEN + TAG_LEN);
    const ct = raw.subarray(1 + IV_LEN + TAG_LEN);
    const key = getKey();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const pt = Buffer.concat([decipher.update(ct), decipher.final()]);
    return pt.toString("utf8");
}