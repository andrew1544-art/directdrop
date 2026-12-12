import sharp from "sharp";
import { createHash } from "node:crypto";

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_DIMENSION = 2048;
export const MAX_IMAGE_PIXELS = 4194304;

const supported = new Map([
    [".png","png"],
    [".jpg","jpeg"],
    [".jpeg","jpeg"],
    [".webp","webp"],
]);

export async function normalizeImage(
    filename:string,
    input:Uint8Array
) {
    if (
        typeof filename!=="string" ||
        filename.length<1 ||
        filename.length>180 ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_. -]*$/.test(filename)
    ) {
        throw new Error("Invalid image filename.");
    }

    const extension = filename
        .slice(filename.lastIndexOf("."))
        .toLowerCase();

    const expectedFormat = supported.get(extension);

    if (!expectedFormat) {
        throw new Error("Unsupported image format.");
    }

    if (
        input.byteLength<1 ||
        input.byteLength>MAX_IMAGE_BYTES
    ) {
        throw new Error("Invalid image size.");
    }

    const image = sharp(Buffer.from(input),{
        failOn:"warning",
        limitInputPixels:MAX_IMAGE_PIXELS,
        animated:false,
    });

    const metadata = await image.metadata();

    if (metadata.format!==expectedFormat) {
        throw new Error("Image format mismatch.");
    }

    if ((metadata.pages ?? 1)>1) {
        throw new Error("Animated images are not supported.");
    }

    if (
        !metadata.width ||
        !metadata.height ||
        metadata.width>MAX_IMAGE_DIMENSION ||
        metadata.height>MAX_IMAGE_DIMENSION ||
        metadata.width*metadata.height>MAX_IMAGE_PIXELS
    ) {
        throw new Error("Image dimensions exceed limits.");
    }

    const output = await image
        .rotate()
        .webp({quality:85})
        .toBuffer({resolveWithObject:true});

    if (
        output.data.byteLength<1 ||
        output.data.byteLength>MAX_IMAGE_BYTES
    ) {
        throw new Error("Normalized image exceeds size limit.");
    }

    return {
        filename:filename.slice(
            0,filename.lastIndexOf(".")
        )+".webp",
        contentType:"image/webp",
        data:output.data,
        width:output.info.width,
        height:output.info.height,
        sizeBytes:output.data.byteLength,
        sha256:createHash("sha256")
            .update(output.data)
            .digest("hex"),
    };
}