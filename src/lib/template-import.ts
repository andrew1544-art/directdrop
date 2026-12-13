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
    "style","a","img","button","main","header","footer","section","article",
    "svg","g","path","circle","rect","line","polyline","polygon","ellipse",
    "text","tspan","defs","linearGradient","radialGradient","stop","clipPath",
    "mask","filter","feGaussianBlur","use","symbol","title","desc",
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

/**
 * Whitelists CSS properties inside a <style> block. Blocks @import,
 * @font-face with url(), external url(), and position:fixed (can overlay
 * our injected download UI). Preserves colors, layout, typography,
 * animations, transitions, transforms, gradients.
 *
 * Non-exhaustive but generous — if users complain, add here.
 */
const CSS_SAFE_PROPS = new Set([
    "color","background","background-color","background-image","background-size",
    "background-position","background-repeat","background-clip","background-origin",
    "border","border-color","border-style","border-width","border-radius",
    "border-top","border-right","border-bottom","border-left","border-collapse",
    "box-shadow","box-sizing","display","flex","flex-direction","flex-wrap",
    "flex-grow","flex-shrink","flex-basis","gap","row-gap","column-gap",
    "grid","grid-template","grid-template-areas","grid-template-columns",
    "grid-template-rows","grid-auto-flow","grid-auto-columns","grid-auto-rows",
    "grid-column","grid-row","align-items","align-content","align-self",
    "justify-items","justify-content","justify-self","order",
    "font","font-family","font-size","font-weight","font-style","font-variant",
    "line-height","letter-spacing","word-spacing","text-align","text-decoration",
    "text-transform","text-shadow","text-overflow","white-space","word-break",
    "overflow-wrap","overflow","overflow-x","overflow-y",
    "width","height","min-width","min-height","max-width","max-height",
    "margin","margin-top","margin-right","margin-bottom","margin-left",
    "padding","padding-top","padding-right","padding-bottom","padding-left",
    "top","right","bottom","left","position","z-index",
    "opacity","visibility","transform","transform-origin","transition",
    "transition-property","transition-duration","transition-timing-function",
    "transition-delay","animation","animation-name","animation-duration",
    "animation-timing-function","animation-delay","animation-iteration-count",
    "animation-direction","animation-fill-mode","animation-play-state",
    "cursor","pointer-events","list-style","list-style-type","list-style-position",
]);

function sanitizeCss(css: string): string {
    // Strip CSS comments. A comment glued to the start of a declaration
    // (e.g. /* note */ --primary: #fff) would break the per-declaration
    // property-name detection below -- the property would be read as
    // "/* note */ --primary" and fail CSS_SAFE_PROPS. Stripping comments
    // up front prevents that. Base64 sourcemaps inside /* */ are removed
    // as a free benefit.
    // Known limitation: a /* */ sequence inside a CSS string value would
    // be incorrectly stripped. Astronomically rare in real templates.
    css = css.replace(/\/\*[\s\S]*?\*\//g, "");
    // Strip @import — external stylesheet load
    css = css.replace(/@import[^;]+;/gi, "");
    // Strip @font-face blocks entirely — external font URLs
    css = css.replace(/@font-face\s*\{[^}]*\}/gi, "");
    // Strip any url() with an http(s):// or protocol-relative source
    css = css.replace(/url\s*\(\s*['"]?(?:https?:)?\/\/[^)]+\)/gi, "none");
    // Strip data:text/html in url() (shouldn't appear but defense)
    css = css.replace(/url\s*\(\s*['"]?data:text\/[^)]+\)/gi, "none");

    // Parse declarations per selector: keep only whitelisted properties
    // Simple approach: split on braces, filter property: value pairs.
    return css.replace(/([^{}]+)\{([^{}]*)\}/g, (_, selector, block) => {
        // Block position:fixed in selectors that could overlay our UI
        const filtered = block
            .split(";")
            .map((decl: string) => decl.trim())
            .filter((decl: string) => {
                if (!decl) return false;
                const colonIdx = decl.indexOf(":");
                if (colonIdx < 0) return false;
                const prop = decl.slice(0, colonIdx).trim().toLowerCase();
                const val = decl.slice(colonIdx + 1).trim().toLowerCase();
                // Custom properties (--foo: ...) are allowed. Safety is enforced by
                // the whole-content URL pre-pass above, which already replaced any
                // url(http(s)://...) or url(data:text/...) with "none" before we
                // get here. Custom props therefore cannot smuggle tracking pixels.
                // They can only carry values already safe for the CSS engine.
                if (prop.startsWith("--")) {
                    if (val.includes("expression(")) return false;
                    return true;
                }
                if (!CSS_SAFE_PROPS.has(prop)) return false;
                if (prop === "position" && val === "fixed") return false;
                if (val.includes("expression(")) return false; // legacy IE XSS
                return true;
            })
            .join(";");
        return filtered ? `${selector.trim()}{${filtered}}` : "";
    });
}

/**
 * Run the full sanitize pipeline on arbitrary HTML. Shared by the upload
 * path (importTemplate) and the rebuild path (template-rebuild.ts) so both
 * produce identical output for identical input. This is the single source
 * of truth for the template allowlist.
 *
 * Pre-pass order (must not be reordered without understanding each step):
 *   1. Marker extraction (comment survives sanitize-html)
 *   2. Escaped-tag decode (only allowlisted tags)
 *   3. <style> CSS whitelist pre-pass
 *   4. External <img src> scrub (1x1 GIF)
 *   5. External <use href> scrub (bare <use>)
 *   6. sanitize-html with full 6a allowlist
 *   7. Marker re-append
 *   8. Visible-content guard
 */
export function sanitizeTemplateHtml(rawHtml: string): string {
    const hadMarker = rawHtml.includes(DOWNLOAD_UI_MARKER);
    let workingHtml = hadMarker
        ? rawHtml.split(DOWNLOAD_UI_MARKER).join("")
        : rawHtml;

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

        // Pre-sanitize <style> blocks with our CSS whitelist
    workingHtml = workingHtml.replace(
        /<style\b[^>]*>([\s\S]*?)<\/style>/gi,
        (_, css) => "<style>" + sanitizeCss(css) + "</style>"
    );

        // Scrub external <img src> and <use href> — allow only data: URIs.
    // External images can leak the reader's IP to the template author's server
    // (tracking pixel) and can break if CORS forbids.
    workingHtml = workingHtml.replace(
        /<img\b[^>]*?\ssrc\s*=\s*["'](?!data:)([^"']*)["']/gi,
        (match, _href) => match.replace(/src\s*=\s*["'][^"']*["']/i, 'src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="')
    );

    // Also scrub SVG <use href> / xlink:href pointing off-document
    workingHtml = workingHtml.replace(
        /<use\b([^>]*?)\s(?:xlink:)?href\s*=\s*["'](?!data:|#)([^"']*)["']/gi,
        (match, attrs) => `<use${attrs}`
    );

    const preSanitized = workingHtml;
    const cleaned = sanitizeHtml(preSanitized,{
        allowedTags,

        allowedAttributes:{
            "*":["style","class","id"],
            "img":["src","alt","width","height"],
            "button":["type"],
            "svg":["xmlns","viewBox","width","height","fill","stroke","stroke-width","stroke-linecap","stroke-linejoin","stroke-dasharray","stroke-dashoffset","aria-hidden","role"],
            "path":["d","fill","stroke","stroke-width","stroke-linecap","stroke-linejoin","stroke-dasharray","stroke-dashoffset","transform"],
            "circle":["cx","cy","r","fill","stroke","stroke-width"],
            "rect":["x","y","width","height","rx","ry","fill","stroke","stroke-width"],
            "line":["x1","x2","y1","y2","stroke","stroke-width","stroke-linecap"],
            "polyline":["points","fill","stroke","stroke-width","stroke-linejoin","stroke-linecap"],
            "polygon":["points","fill","stroke","stroke-width"],
            "ellipse":["cx","cy","rx","ry","fill","stroke","stroke-width"],
            "text":["x","y","fill","font-size","font-family","text-anchor"],
            "tspan":["x","y","dx","dy","fill","font-size"],
            "linearGradient":["id","x1","x2","y1","y2","gradientUnits"],
            "radialGradient":["id","cx","cy","r","fx","fy","gradientUnits"],
            "stop":["offset","stop-color","stop-opacity"],
            "use":["href","xlink:href","x","y","width","height"],
            "symbol":["id","viewBox"],
        },

        allowedStyles,

        // Only data: URIs allowed, and only on <img>. External http(s):// blocked.
        // svg xlink:href also needs data: support.
        allowedSchemes:["data"],
        allowProtocolRelative:false,

        disallowedTagsMode:"discard",

        nonTextTags:[
            "script",
            "textarea",
            "option",
            "noscript",
            "iframe",
            "object",
            "embed",
            "math",
            "template",
        ],

        parseStyleAttributes:true,

        // <style> is deliberately allowed after our pre-pass sanitizeCss()
        // filters CSS properties. allowVulnerableTags is required by
        // sanitize-html to acknowledge that <style> is XSS-prone by nature.
        // This is safe here because:
        // 1. CSP on /d/[id] blocks inline event handlers and external scripts
        // 2. Our pre-pass strips @import, @font-face, external url(),
        //    position:fixed, and expression()
        // 3. User's <script> tags are still stripped by nonTextTags
        allowVulnerableTags:true,
        nestingLimit:20,
    }).trim();
    const html = hadMarker ? (cleaned + DOWNLOAD_UI_MARKER) : cleaned;

    // "Visible content" means any of:
    //   a) Text content outside tags (the obvious case)
    //   b) A visible structural tag: <svg>, <img>, headings, paragraphs, anchors
    // A purely visual template (hero icon + data-URI logo, no prose) is valid.
    const strippedText = html.replace(/<[^>]*>/g,"").trim();
    const hasVisualTag = /<(img|svg|h[1-6]|p|a|button|hr|table|ul|ol)\b/i.test(html);
    if (!html || (!strippedText && !hasVisualTag)) {
        throw new Error(
            "Template contains no supported visible content."
        );
    }

    return html;
}

/**
 * Validate + sanitize a user-uploaded template and return the full
 * import result (sha, size, sanitized flag). The pipeline is delegated to
 * sanitizeTemplateHtml so the rebuild path can reuse it.
 */
export function importTemplate(rawInput: unknown) {
    const input = templateInputSchema.parse(rawInput);

    if (
        Buffer.byteLength(input.html,"utf8")
            > MAX_TEMPLATE_BYTES
    ) {
        throw new Error("Template exceeds size limit.");
    }

    const html = sanitizeTemplateHtml(input.html);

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