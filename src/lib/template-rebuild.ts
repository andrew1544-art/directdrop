import * as cheerio from "cheerio";
import sanitizeHtml from "sanitize-html";

export const MAX_TEMPLATE_BYTES = 262144;
export const DOWNLOAD_UI_MARKER = "<!-- DOWNLOAD_UI -->";

export type RebuildFormat = "html" | "mjml";

export interface RebuildResult {
  format: RebuildFormat;
  sanitizedHtml: string;
  mjmlSource?: string;
}

const ALLOWED_TAGS = [
  "main","header","footer","section","article",
  "aside","div","span",
  "h1","h2","h3","h4","h5","h6",
  "p","strong","em","b","i","small",
  "ul","ol","li","br","hr",
  "blockquote","figure","figcaption",
  "table","thead","tbody","tr","th","td",
];

const ALLOWED_STYLES: Record<string, Record<string, RegExp[]>> = {
  "*": {
    "color": [/^#[0-9a-fA-F]{6}$/],
    "background-color": [/^#[0-9a-fA-F]{6}$/],
    "text-align": [/^(left|center|right)$/],
    "font-size": [/^(?:[1-9]|[1-5][0-9]|6[0-4])px$/],
    "font-weight": [/^(normal|bold|[1-9]00)$/],
    "border-radius": [/^(?:[0-9]|[1-3][0-9]|40)px$/],
    "padding": [/^(?:[0-9]|[1-5][0-9]|60)px$/],
    "margin": [/^(?:[0-9]|[1-5][0-9]|60)px$/],
  },
};

function sanitize(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { "*": ["style"] },
    allowedStyles: ALLOWED_STYLES,
    allowedSchemes: [],
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    nonTextTags: [
      "script","style","textarea","option","noscript",
      "iframe","object","embed","svg","math","template",
    ],
    parseStyleAttributes: true,
    nestingLimit: 20,
  }).trim();
}

function assertSize(html: string, label: string) {
  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes < 1 || bytes > MAX_TEMPLATE_BYTES) {
    throw new Error(
      `${label} is ${bytes} bytes — must be between 1 and ${MAX_TEMPLATE_BYTES}.`
    );
  }
}

export function rebuildToHtml(sourceHtml: string): RebuildResult {
  const sanitizedHtml = sanitize(sourceHtml);
  assertSize(sanitizedHtml, "Sanitized HTML");
  return { format: "html", sanitizedHtml };
}

export async function rebuildToMjml(sourceHtml: string): Promise<RebuildResult> {
  // Lazy import: mjml is externalized in next.config.ts so this resolves to a
  // real Node require() at runtime, bypassing Turbopack's CJS analysis.
  const mjml2html = (await import("mjml")).default;
  const $ = cheerio.load(sourceHtml);
  const bodyHtml = $("body").length ? ($("body").html() ?? "") : $.html();
  const $body = cheerio.load(`<div id="__root">${bodyHtml}</div>`);
  const $root = $body("#__root");

  const sections: string[] = [];

  $root.find("*").each((_: number, el: any) => {
    const $el = $body(el);
    const tag = (el as any).tagName?.toLowerCase?.() ?? "";

    if (["div","section","header","footer","main","article","aside","span"].includes(tag)) {
      return;
    }
    if ($el.parents("h1,h2,h3,h4,h5,h6,p,hr,a").length > 0) {
      return;
    }

    if (/^h[1-6]$/.test(tag)) {
      const n = Number(tag[1]);
      const size = n === 1 ? "32px" : n === 2 ? "26px" : n === 3 ? "22px" : "18px";
      sections.push(
        `<mj-section><mj-column><mj-text font-size="${size}" font-weight="700">${escapeXml($el.html() ?? "")}</mj-text></mj-column></mj-section>`
      );
      return;
    }
    if (tag === "p") {
      sections.push(
        `<mj-section><mj-column><mj-text>${escapeXml($el.html() ?? "")}</mj-text></mj-column></mj-section>`
      );
      return;
    }
    if (tag === "hr") {
      sections.push(`<mj-section><mj-column><mj-divider border-color="#e5e7eb" /></mj-column></mj-section>`);
      return;
    }
    if (tag === "a") {
      const href = $el.attr("href") ?? "#";
      const text = ($el.text() || "Download").trim() || "Download";
      sections.push(
        `<mj-section><mj-column><mj-button href="${escapeXml(href)}">${escapeXml(text)}</mj-button></mj-column></mj-section>`
      );
    }
  });

  // Put an explicit marker-slot paragraph as the LAST section so the
  // download UI injection point is preserved post-compile. MJML will
  // render this as a <p> text node containing the literal comment — but
  // mj-text does NOT preserve HTML comments as-is in output. So we
  // place the marker OUTSIDE MJML compilation below.
  const mjmlSource = `<mjml>
  <mj-body>
    ${sections.join("\n    ")}
  </mj-body>
</mjml>`;

  const compiled = mjml2html(mjmlSource, { validationLevel: "soft" });

  if (!compiled.html) {
    return rebuildToHtml(sourceHtml);
  }

  let sanitizedHtml = sanitize(compiled.html);

  // Ensure marker survives. MJML compilation may drop comments.
  // If source had the marker and output doesn't, append it inside a
  // structural block so Phase 5 injection still has a target.
  if (sourceHtml.includes(DOWNLOAD_UI_MARKER) && !sanitizedHtml.includes(DOWNLOAD_UI_MARKER)) {
    // Insert before closing </body> if present, else append.
    const idx = sanitizedHtml.toLowerCase().lastIndexOf("</body>");
    if (idx !== -1) {
      sanitizedHtml = sanitizedHtml.slice(0, idx) + DOWNLOAD_UI_MARKER + sanitizedHtml.slice(idx);
    } else {
      sanitizedHtml = sanitizedHtml + DOWNLOAD_UI_MARKER;
    }
  }

  assertSize(sanitizedHtml, "Sanitized MJML-compiled HTML");

  return {
    format: "mjml",
    sanitizedHtml,
    mjmlSource,
  };
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}