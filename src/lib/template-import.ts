import sanitizeHtml from "sanitize-html";
import { z } from "zod";
import { createHash } from "node:crypto";

export const MAX_TEMPLATE_BYTES = 262144;
export const DOWNLOAD_UI_MARKER = "<!-- DOWNLOAD_UI -->";

export const templateInputSchema = z.object({
    name:z.string().trim().min(1).max(100),
    filename:z.string().trim().min(1).max(180)
        .regex(/^[a-zA-Z0-9][a-zA-Z0-9_. -]*\.html?$/i),
    html:z.string().min(1).max(MAX_TEMPLATE_BYTES),
}).strict();

const allowedTags = [
    "main","header","footer","section","article",
    "aside","div","span",
    "h1","h2","h3","h4","h5","h6",
    "p","strong","em","b","i","small",
    "ul","ol","li","br","hr",
    "blockquote","figure","figcaption",
    "table","thead","tbody","tr","th","td",
];

const allowedStyles = {
    "*":{
        "color":[/^#[0-9a-fA-F]{6}$/],
        "background-color":[/^#[0-9a-fA-F]{6}$/],
        "text-align":[/^(left|center|right)$/],
        "font-size":[/^(?:[1-9]|[1-5][0-9]|6[0-4])px$/],
        "font-weight":[/^(normal|bold|[1-9]00)$/],
        "border-radius":[/^(?:[0-9]|[1-3][0-9]|40)px$/],
        "padding":[/^(?:[0-9]|[1-5][0-9]|60)px$/],
        "margin":[/^(?:[0-9]|[1-5][0-9]|60)px$/],
    },
};

export function importTemplate(rawInput: unknown) {
    const input = templateInputSchema.parse(rawInput);

    if (
        Buffer.byteLength(input.html,"utf8")
            > MAX_TEMPLATE_BYTES
    ) {
        throw new Error("Template exceeds size limit.");
    }

    const hadMarker = input.html.includes(DOWNLOAD_UI_MARKER);
    let workingHtml = hadMarker
        ? input.html.split(DOWNLOAD_UI_MARKER).join("")
        : input.html;

    // Normalize escaped-tag text: users frequently copy HTML snippets that
    // contain literal "&lt;strong&gt;" instead of "<strong>". For tags in our
    // allowlist, decode once so the sanitizer sees real tags (which it will
    // keep) instead of text (which renders as escaped). Tags NOT in the
    // allowlist stay encoded and are then discarded by the sanitizer.
    const decodableTags = allowedTags.join("|");
    workingHtml = workingHtml.replace(
        new RegExp("&lt;(\/?)(" + decodableTags + ")((?:\\s+[^&]*?)?)&gt;", "g"),
        "<$1$2$3>"
    );

    const preSanitized = workingHtml;
    const cleaned = sanitizeHtml(preSanitized,{
        allowedTags,

        allowedAttributes:{
            "*":["style","class","id"],
        },

        allowedStyles,

        allowedSchemes:[],
        allowProtocolRelative:false,

        disallowedTagsMode:"discard",

        nonTextTags:[
            "script",
            "style",
            "textarea",
            "option",
            "noscript",
            "iframe",
            "object",
            "embed",
            "svg",
            "math",
            "template",
        ],

        parseStyleAttributes:true,
        nestingLimit:20,
    }).trim();
    const html = hadMarker ? (cleaned + DOWNLOAD_UI_MARKER) : cleaned;

    if (!html || !html.replace(/<[^>]*>/g,"").trim()) {
        throw new Error(
            "Template contains no supported visible content."
        );
    }

    return {
        name:input.name,
        filename:input.filename,
        html,
        sha256:createHash("sha256")
            .update(html,"utf8")
            .digest("hex"),
        sizeBytes:Buffer.byteLength(html,"utf8"),
        sanitized:html !== input.html.trim(),
        format:"sanitized-html" as const,
        status:"draft" as const,
    };
}