import { describe, expect, it } from "vitest";

import {
    importTemplate,
    MAX_TEMPLATE_BYTES,
} from "./template-import";

function parse(html:string) {
    return importTemplate({
        name:"Example template",
        filename:"landing.html",
        html,
    });
}

describe("custom template importer",()=>{

    it("preserves supported page structure",()=>{
        const result = parse(
            "<main><h1>Welcome</h1><p>Documentation</p></main>"
        );

        expect(result.html).toContain("<main>");
        expect(result.html).toContain("<h1>Welcome</h1>");
        expect(result.status).toBe("draft");
    });

    it("preserves supported inline colors",()=>{
        const result = parse(
            '<p style="color:#FF6600">Welcome</p>'
        );

        expect(result.html).toContain("color:#FF6600");
    });

    it("preserves supported typography",()=>{
        const result = parse(
            '<h1 style="font-size:32px;font-weight:bold">Welcome</h1>'
        );

        expect(result.html).toContain("font-size:32px");
        expect(result.html).toContain("font-weight:bold");
    });

    it("removes executable scripts",()=>{
        const result = parse(
            "<p>Welcome</p><script>alert(1)</script>"
        );

        expect(result.html).not.toContain("script");
        expect(result.html).not.toContain("alert");
    });

    it("removes inline event handlers",()=>{
        const result = parse(
            '<div onclick="alert(1)">Welcome</div>'
        );

        expect(result.html).not.toContain("onclick");
        expect(result.html).not.toContain("alert");
    });

    it("removes external links",()=>{
        const result = parse(
            '<p>Welcome</p><a href="https://example.invalid">Link</a>'
        );

        expect(result.html).not.toContain("href");
        expect(result.html).not.toContain("https://");
    });

    it("removes embedded frames",()=>{
        const result = parse(
            '<p>Welcome</p><iframe src="https://example.invalid"></iframe>'
        );

        expect(result.html).not.toContain("iframe");
        expect(result.html).not.toContain("src=");
    });

    it("removes remote image requests",()=>{
        const result = parse(
            '<p>Welcome</p><img src="https://example.invalid/image.png">'
        );

        expect(result.html).not.toContain("<img");
        expect(result.html).not.toContain("src=");
    });

    it("removes credential collection controls",()=>{
        const result = parse(
            '<p>Welcome</p><form><input type="password"><button>Submit</button></form>'
        );

        expect(result.html).not.toContain("<form");
        expect(result.html).not.toContain("<input");
        expect(result.html).not.toContain("<button");
    });

    it("removes automatic redirects",()=>{
        const result = parse(
            '<meta http-equiv="refresh" content="0;url=https://example.invalid"><p>Welcome</p>'
        );

        expect(result.html).not.toContain("http-equiv");
        expect(result.html).not.toContain("<meta");
    });

    it("removes CSS network requests",()=>{
        const result = parse(
            '<p style="background-image:url(https://example.invalid)">Welcome</p>'
        );

        expect(result.html).not.toContain("url(");
        expect(result.html).not.toContain("background-image");
    });

    it("removes fixed-position overlays",()=>{
        const result = parse(
            '<div style="position:fixed;z-index:99999">Welcome</div>'
        );

        expect(result.html).not.toContain("position");
        expect(result.html).not.toContain("z-index");
    });

    it("removes arbitrary stylesheet blocks",()=>{
        const result = parse(
            "<style>body{display:none}</style><p>Welcome</p>"
        );

        expect(result.html).not.toContain("<style");
        expect(result.html).not.toContain("display:none");
    });

    it("removes SVG executable content",()=>{
        const result = parse(
            '<svg onload="alert(1)"></svg><p>Welcome</p>'
        );

        expect(result.html).not.toContain("<svg");
        expect(result.html).not.toContain("onload");
    });

    it("rejects empty templates",()=>{
        expect(()=>parse("")).toThrow();
    });

    it("rejects script-only templates",()=>{
        expect(()=>parse(
            "<script>alert(1)</script>"
        )).toThrow();
    });

    it("rejects oversized templates",()=>{
        expect(()=>parse(
            "a".repeat(MAX_TEMPLATE_BYTES+1)
        )).toThrow();
    });

    it("rejects oversized UTF-8 content",()=>{
        expect(()=>parse(
            "é".repeat(MAX_TEMPLATE_BYTES)
        )).toThrow();
    });

    it("rejects unsupported filename extensions",()=>{
        expect(()=>importTemplate({
            name:"Example",
            filename:"landing.exe",
            html:"<p>Welcome</p>",
        })).toThrow();
    });

    it("rejects path traversal filenames",()=>{
        expect(()=>importTemplate({
            name:"Example",
            filename:"../landing.html",
            html:"<p>Welcome</p>",
        })).toThrow();
    });

    it("rejects client-supplied publishing status",()=>{
        expect(()=>importTemplate({
            name:"Example",
            filename:"landing.html",
            html:"<p>Welcome</p>",
            status:"published",
        })).toThrow();
    });

    it("generates deterministic content hashes",()=>{
        const first = parse("<p>Welcome</p>");
        const second = parse("<p>Welcome</p>");

        expect(first.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(first.sha256).toBe(second.sha256);
    });

    it("detects sanitized content changes",()=>{
        expect(parse(
            "<p>Welcome</p><script>alert(1)</script>"
        ).sanitized).toBe(true);
    });

    it("records sanitized content size",()=>{
        const result = parse("<p>Welcome</p>");

        expect(result.sizeBytes).toBe(
            Buffer.byteLength(result.html,"utf8")
        );
    });
});