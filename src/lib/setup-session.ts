import {
    createHash,
    createHmac,
    randomBytes,
    timingSafeEqual
} from "node:crypto";

export const SETUP_COOKIE = "directdrop_setup";

export const SETUP_SESSION_SECONDS = 900;

function secret(): string | null {
    const value = process.env.COMPANY_SETUP_KEY;

    return value && value.length >= 32
        ? value
        : null;
}

function equal(a: string, b: string): boolean {
    const digest = (value: string) =>
        createHash("sha256").update(value).digest();

    return timingSafeEqual(digest(a), digest(b));
}

export function verifySetupCredential(
    credential: string
): boolean {
    const configured = secret();

    return Boolean(
        configured &&
        credential.length <= 256 &&
        equal(credential, configured)
    );
}

export function createSetupSession(): string {
    const configured = secret();

    if (!configured) {
        throw new Error("Setup authorization unavailable.");
    }

    const expires =
        Math.floor(Date.now() / 1000) +
        SETUP_SESSION_SECONDS;

    const nonce = randomBytes(32).toString("hex");

    const payload = `${expires}.${nonce}`;

    const signature = createHmac("sha256", configured)
        .update(`directdrop-setup-v1:${payload}`)
        .digest("hex");

    return `${payload}.${signature}`;
}

export function verifySetupSession(
    token: string | undefined
): boolean {
    const configured = secret();

    if (!configured || !token || token.length > 256) {
        return false;
    }

    const parts = token.split(".");

    if (parts.length !== 3) {
        return false;
    }

    const [expires, nonce, signature] = parts;

    if (
        !/^\d{10,12}$/.test(expires) ||
        !/^[a-f0-9]{64}$/.test(nonce) ||
        !/^[a-f0-9]{64}$/.test(signature)
    ) {
        return false;
    }

    const now = Math.floor(Date.now() / 1000);
    const expiry = Number(expires);

    if (
        expiry <= now ||
        expiry > now + SETUP_SESSION_SECONDS
    ) {
        return false;
    }

    const expected = createHmac("sha256", configured)
        .update(`directdrop-setup-v1:${expires}.${nonce}`)
        .digest("hex");

    return equal(signature, expected);
}