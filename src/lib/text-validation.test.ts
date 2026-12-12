import {describe,it,expect} from "vitest";
import {validatePlainText} from "./text-validation";

describe("plain text validation",()=>{
    const encode=(value:string)=>
        new TextEncoder().encode(value);

    it("accepts ordinary text",()=>{
        expect(validatePlainText(
            encode("Product documentation")
        )).toBe("Product documentation");
    });

    it("accepts multilingual text",()=>{
        expect(validatePlainText(
            encode("Hello. Bonjour. Habari.")
        )).toBe("Hello. Bonjour. Habari.");
    });

    it("accepts normal line breaks",()=>{
        expect(validatePlainText(
            encode("Line one\r\nLine two\tEnd")
        )).toContain("Line two");
    });

    it("rejects empty input",()=>{
        expect(()=>validatePlainText(
            new Uint8Array()
        )).toThrow();
    });

    it("rejects whitespace only",()=>{
        expect(()=>validatePlainText(
            encode(" \r\n\t")
        )).toThrow();
    });

    it("rejects invalid UTF-8",()=>{
        expect(()=>validatePlainText(
            Uint8Array.from([255,254,253])
        )).toThrow();
    });

    it("rejects binary null bytes",()=>{
        expect(()=>validatePlainText(
            Uint8Array.from([77,90,0,0,1])
        )).toThrow();
    });

    it("rejects unsupported control characters",()=>{
        expect(()=>validatePlainText(
            encode("Document\u001B")
        )).toThrow();
    });

    it("rejects directional overrides",()=>{
        expect(()=>validatePlainText(
            encode("Document\u202E")
        )).toThrow();
    });

    it("rejects oversized documents",()=>{
        expect(()=>validatePlainText(
            new Uint8Array(3*1024*1024+1)
        )).toThrow();
    });
});