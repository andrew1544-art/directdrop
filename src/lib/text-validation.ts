export function validatePlainText(data:Uint8Array):string {
    if (
        data.byteLength===0 ||
        data.byteLength>3*1024*1024
    ) {
        throw new Error("Invalid text document size.");
    }

    let text:string;

    try {
        text=new TextDecoder("utf-8",{
            fatal:true
        }).decode(data);
    } catch {
        throw new Error("Valid UTF-8 text required.");
    }

    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u.test(text)) {
        throw new Error("Binary or unsupported control characters.");
    }

    if (/[\u202A-\u202E\u2066-\u2069]/u.test(text)) {
        throw new Error("Unsupported directional control characters.");
    }

    if (!text.trim()) {
        throw new Error("Empty text document.");
    }

    return text;
}