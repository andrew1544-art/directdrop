import { describe,expect,it } from "vitest";
import { createHash } from "node:crypto";
import sharp from "sharp";

import {
    normalizeImage,
    MAX_IMAGE_BYTES,
} from "./image-validation";

async function sample(
    format:"png"|"jpeg"|"webp"="png",
    width=120,
    height=80
) {
    return sharp({
        create:{
            width,
            height,
            channels:3,
            background:"#2563EB",
        }
    }).toFormat(format).toBuffer();
}

describe("image validation",()=>{

    it("normalizes PNG to WebP",async()=>{
        const result = await normalizeImage(
            "sample.png",await sample()
        );

        expect(result.filename).toBe("sample.webp");
        expect(result.contentType).toBe("image/webp");
        expect(result.width).toBe(120);
        expect(result.height).toBe(80);

        expect(
            (await sharp(result.data).metadata()).format
        ).toBe("webp");
    });

    it("normalizes JPEG",async()=>{
        const result = await normalizeImage(
            "sample.jpg",await sample("jpeg")
        );

        expect(result.contentType).toBe("image/webp");
    });

    it("normalizes WebP",async()=>{
        const result = await normalizeImage(
            "sample.webp",await sample("webp")
        );

        expect(result.width).toBe(120);
    });

    it("accepts uppercase extensions",async()=>{
        const result = await normalizeImage(
            "sample.PNG",await sample()
        );

        expect(result.filename).toBe("sample.webp");
    });

    it("rejects SVG",async()=>{
        await expect(normalizeImage(
            "sample.svg",
            Buffer.from("<svg></svg>")
        )).rejects.toThrow();
    });

    it("rejects executable extensions",async()=>{
        await expect(normalizeImage(
            "sample.exe",await sample()
        )).rejects.toThrow();
    });

    it("rejects disguised non-image content",async()=>{
        await expect(normalizeImage(
            "sample.png",
            Buffer.from("Not an image")
        )).rejects.toThrow();
    });

    it("rejects mismatched image formats",async()=>{
        await expect(normalizeImage(
            "sample.png",await sample("jpeg")
        )).rejects.toThrow();
    });

    it("rejects path traversal",async()=>{
        await expect(normalizeImage(
            "../sample.png",await sample()
        )).rejects.toThrow();
    });

    it("rejects empty images",async()=>{
        await expect(normalizeImage(
            "sample.png",Buffer.alloc(0)
        )).rejects.toThrow();
    });

    it("rejects oversized input",async()=>{
        await expect(normalizeImage(
            "sample.png",
            Buffer.alloc(MAX_IMAGE_BYTES+1)
        )).rejects.toThrow();
    });

    it("rejects excessive image width",async()=>{
        await expect(normalizeImage(
            "sample.png",
            await sample("png",2049,80)
        )).rejects.toThrow();
    });

    it("rejects excessive image height",async()=>{
        await expect(normalizeImage(
            "sample.png",
            await sample("png",80,2049)
        )).rejects.toThrow();
    });

    it("rejects excessive pixel counts",async()=>{
        await expect(normalizeImage(
            "sample.png",
            await sample("png",2200,2200)
        )).rejects.toThrow();
    });

    it("rejects corrupted image data",async()=>{
        const data = await sample();

        await expect(normalizeImage(
            "sample.png",
            data.subarray(0,20)
        )).rejects.toThrow();
    });

    it("generates the normalized content hash",async()=>{
        const result = await normalizeImage(
            "sample.png",await sample()
        );

        expect(result.sha256).toBe(
            createHash("sha256")
                .update(result.data)
                .digest("hex")
        );

        expect(result.sizeBytes)
            .toBe(result.data.byteLength);
    });

    it("removes unnecessary image metadata",async()=>{
        const source = await sharp({
            create:{
                width:120,
                height:80,
                channels:3,
                background:"#2563EB",
            }
        })
        .withMetadata()
        .jpeg()
        .toBuffer();

        const result = await normalizeImage(
            "sample.jpg",source
        );

        const metadata = await sharp(
            result.data
        ).metadata();

        expect(metadata.exif).toBeUndefined();
        expect(metadata.xmp).toBeUndefined();
        expect(metadata.iptc).toBeUndefined();
    });

});