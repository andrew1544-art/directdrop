import { createHash } from "node:crypto";

export const supportedExtensions = [
    ".exe",
    ".dll",
    ".msi",
    ".msix",
    ".zip",
    ".pdf",
    ".txt",
] as const;

export function validateFilename(filename: string) {
    const name = filename.normalize("NFC");

    if (
        name.length === 0 ||
        name.length > 180 ||
        name !== name.trim() ||
        /[\x00-\x1f\x7f]/.test(name) ||
        /[<>:"/\\|?*]/.test(name) ||
        /[\u202a-\u202e\u2066-\u2069]/.test(name) ||
        name.startsWith(".") ||
        name.endsWith(".")
    ) {
        throw new Error("Invalid filename.");
    }

    const stem = name.split(".")[0].trim();

    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(stem)) {
        throw new Error("Reserved filename.");
    }

    const index = name.lastIndexOf(".");

    if (index < 1) {
        throw new Error("File extension required.");
    }

    const extension = name.slice(index).toLowerCase();

    if (!supportedExtensions.some(value => value === extension)) {
        throw new Error("Unsupported file extension.");
    }

    return { filename: name, extension };
}

export function validateSize(size: number) {
    const limit = Number(
        process.env.MAX_UPLOAD_BYTES || "104857600"
    );

    if (
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 104857600
    ) {
        throw new Error("Invalid upload size configuration.");
    }

    if (
        !Number.isSafeInteger(size) ||
        size <= 0 ||
        size > limit
    ) {
        throw new Error("Invalid file size.");
    }

    return size;
}

export function inspectFile(
    filename: string,
    data: Uint8Array,
    contentType: string = "application/octet-stream"
) {
    const name = validateFilename(filename);

    validateSize(data.byteLength);

    return {
        ...name,
        sizeBytes: data.byteLength,
        sha256: createHash("sha256").update(data).digest("hex"),
        contentType,
        scanStatus: "pending",
        signatureStatus: "pending",
        distributionStatus: "quarantined",
    } as const;
}