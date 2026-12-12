import { describe, expect, it } from "vitest";

import {
    validateFilename,
    validateSize,
    inspectFile,
} from "./file-validation";

describe("file validation", () => {
    it("accepts supported filenames", () => {
        expect(validateFilename("installer.exe").extension)
            .toBe(".exe");

        expect(validateFilename("document.pdf").extension)
            .toBe(".pdf");
    });

    it("rejects path traversal", () => {
        expect(() => validateFilename("../file.exe")).toThrow();
        expect(() => validateFilename("..\\file.exe")).toThrow();
    });

    it("rejects unsupported extensions", () => {
        expect(() => validateFilename("file.bat")).toThrow();
        expect(() => validateFilename("file.js")).toThrow();
    });

    it("rejects reserved Windows filenames", () => {
        expect(() => validateFilename("CON.exe")).toThrow();
        expect(() => validateFilename("NUL.txt")).toThrow();
    });

    it("rejects misleading Unicode controls", () => {
        expect(() =>
            validateFilename("file\u202eexe.txt")
        ).toThrow();
    });

    it("rejects empty files", () => {
        expect(() => validateSize(0)).toThrow();
    });

    it("rejects oversized files", () => {
        expect(() => validateSize(104857601)).toThrow();
    });

    it("calculates correct SHA256", () => {
        const result = inspectFile(
            "test.txt",
            Buffer.from("abc")
        );

        expect(result.sha256).toBe(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    });

    it("defaults to quarantine", () => {
        const result = inspectFile(
            "test.txt",
            Buffer.from("test")
        );

        expect(result.distributionStatus).toBe("quarantined");
        expect(result.scanStatus).toBe("pending");
        expect(result.signatureStatus).toBe("pending");
    });
});