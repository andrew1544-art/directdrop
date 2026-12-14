import * as cheerio from "cheerio";
import type { DownloadMode } from "@/components/public/DownloadScript";

export const DOWNLOAD_UI_MARKER = "<!-- DOWNLOAD_UI -->";

export interface RenderDownloadUiInput {
  mode: DownloadMode;
  exeUrl: string;
  dllUrl: string;
  exeName: string;
  dllName: string;
  buttonText?: string;
  /**
   * When true, the emitted markup uses the user's own CSS class names
   * (.download-buttons wrapper, .download-btn anchors) instead of inline
   * #2563eb styling. The user's <style> block must therefore define those
   * classes â€” injectDownloadUi computes this by cheerio-checking the
   * template before calling renderDownloadUi. When false (default),
   * current inline-style behavior is preserved for templates that don't
   * define their own button design.
   */
  useUserClasses?: boolean;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escAttr(s: string): string {
  return esc(s).replace(/"/g, "&quot;");
}

/**
 * Produces a self-contained HTML fragment matching DownloadScript's DOM contract.
 * Inline styles only â€” this fragment is injected via dangerouslySetInnerHTML so
 * no <style> block is needed.
 */
export function renderDownloadUi(input: RenderDownloadUiInput): string {
  const { mode, exeUrl, dllUrl, exeName, dllName } = input;
  const buttonText = input.buttonText || "Download both files";
  const useUser = input.useUserClasses === true;

  // Default inline-style palette (used when the template has no .download-btn
  // class of its own). When useUser is true, class="download-btn" is emitted
  // on primary anchors and the user's <style> block applies its own gradient,
  // radius, animation, etc. IDs stay identical in both modes so
  // DownloadScript's getElementById lookups always resolve.
  const btnBase =
    "display:block;width:100%;padding:14px 16px;border-radius:10px;border:none;" +
    "font-size:15px;font-weight:600;cursor:pointer;text-align:center;text-decoration:none;" +
    "font-family:system-ui,sans-serif;";
  const primary = btnBase + "background:#2563eb;color:#ffffff;";
  const secondary = btnBase + "background:#1e293b;color:#f1f5f9;border:1px solid #94a3b8;";

  // Helper: emit a primary anchor. Inline style when !useUser,
  // class="download-btn" when useUser.
  const primaryAnchor = (id: string | null, href: string, label: string): string => {
    const idAttr = id ? ` id="${id}"` : "";
    if (useUser) {
      return `<a${idAttr} href="${escAttr(href)}" download class="download-btn">${esc(label)}</a>`;
    }
    return `<a${idAttr} href="${escAttr(href)}" download style="${primary}">${esc(label)}</a>`;
  };

  const fallbackWrapStyle = useUser
    ? 'id="dl-fallback" style="margin-top:20px;display:none;grid-gap:8px;"'
    : 'id="dl-fallback" style="margin-top:20px;display:none;grid-gap:8px;"';
  const fallbackWrapOpen = `<div ${fallbackWrapStyle}>`;

  switch (mode) {
    case "auto-both":
      return `
<a id="dl-exe-auto" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true"></a>
<a id="dl-dll-auto" href="${escAttr(dllUrl)}" download style="display:none" aria-hidden="true"></a>
<p id="auto-both-text" style="margin:12px 0;font-size:15px;text-align:center;color:inherit">Preparing downloadsâ€¦</p>
<p style="margin:10px 0 0;font-size:12px;text-align:center;opacity:0.8">If your browser asks to allow multiple downloads, click Allow.</p>
${fallbackWrapOpen}
  ${primaryAnchor(null, exeUrl, `Download the file (direct)`)}
  ${useUser
    ? `<a href="${escAttr(dllUrl)}" download class="download-btn">${esc(`Download the DLL (direct)`)}</a>`
    : `<a href="${escAttr(dllUrl)}" download style="${secondary}">Download the DLL (direct)</a>`}
</div>`;

    case "auto-exe":
      return `
<p style="margin:0 0 12px;font-size:13px;opacity:0.8">Your EXE download starts automatically. Use the button below for the DLL.</p>
<a id="dl-exe-auto" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true"></a>
${primaryAnchor("dl-dll-btn", dllUrl, `Download the DLL`)}
${fallbackWrapOpen}
  ${useUser
    ? `<a href="${escAttr(exeUrl)}" download class="download-btn">${esc(`Download the file (direct)`)}</a>`
    : `<a href="${escAttr(exeUrl)}" download style="${secondary}">Download the file (direct)</a>`}
</div>`;

    case "auto-dll":
      return `
<p style="margin:0 0 12px;font-size:13px;opacity:0.8">Your DLL download starts automatically. Use the button below for the EXE.</p>
<a id="dl-dll-auto" href="${escAttr(dllUrl)}" download style="display:none" aria-hidden="true"></a>
${primaryAnchor("dl-exe-btn", exeUrl, `Download the file`)}
${fallbackWrapOpen}
  ${useUser
    ? `<a href="${escAttr(dllUrl)}" download class="download-btn">${esc(`Download the DLL (direct)`)}</a>`
    : `<a href="${escAttr(dllUrl)}" download style="${secondary}">Download the DLL (direct)</a>`}
</div>`;

    case "both-button":
      return `
${useUser
  ? `<button id="dl-both-btn" type="button" class="download-btn">${esc(buttonText)}</button>`
  : `<button id="dl-both-btn" type="button" style="${primary}">${esc(buttonText)}</button>`}
<p style="margin:10px 0 0;font-size:12px;opacity:0.8">If your browser asks to allow multiple downloads, click Allow.</p>
<a id="dl-exe" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true"></a>
<a id="dl-dll" href="${escAttr(dllUrl)}" download style="display:none" aria-hidden="true"></a>
${fallbackWrapOpen}
  ${primaryAnchor(null, exeUrl, `Download the file (direct)`)}
  ${useUser
    ? `<a href="${escAttr(dllUrl)}" download class="download-btn">${esc(`Download the DLL (direct)`)}</a>`
    : `<a href="${escAttr(dllUrl)}" download style="${secondary}">Download the DLL (direct)</a>`}
</div>`;

    case "auto-single":
      return `
<p style="margin:0 0 12px;font-size:13px;opacity:0.8">Your download starts automatically. Use the button below if it did not.</p>
<a id="dl-single-auto" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true"></a>
${primaryAnchor("dl-single-btn", exeUrl, `Download the file`)}
${fallbackWrapOpen}
  ${useUser
    ? `<a href="${escAttr(exeUrl)}" download class="download-btn">${esc(`Download the file (direct)`)}</a>`
    : `<a href="${escAttr(exeUrl)}" download style="${secondary}">Download the file (direct)</a>`}
</div>`;

    case "single-button":
      return `
${primaryAnchor("dl-single-btn", exeUrl, `Download the file`)}
${fallbackWrapOpen}
  ${useUser
    ? `<a href="${escAttr(exeUrl)}" download class="download-btn">${esc(`Download the file (direct)`)}</a>`
    : `<a href="${escAttr(exeUrl)}" download style="${secondary}">Download the file (direct)</a>`}
</div>`;

    case "separate-buttons":
      return `
<div style="display:grid;gap:8px;margin-top:4px;">
  ${primaryAnchor("dl-exe", exeUrl, `Download the file`)}
  ${useUser
    ? `<a id="dl-dll" href="${escAttr(dllUrl)}" download class="download-btn">${esc(`Download the DLL`)}</a>`
    : `<a id="dl-dll" href="${escAttr(dllUrl)}" download style="${secondary}">Download the DLL</a>`}
</div>`;
  }
}

/**
 * Replace the marker if present, else append just before </body> (fallback
 * appends to end of html â€” keeps custom templates valid).
 */
/**
 * Locate the region of templateHtml where the download UI should be injected.
 * Returns byte offsets [start, end) of the element's outerHTML, or null.
 *
 * Priority order: explicit markers â†’ common class/id â†’ generic containers.
 * Fallback (null) means the caller should append.
 */
export function findActionArea(html: string): { start: number; end: number } | null {
  // 1) Marker comment fast path
  const marker = DOWNLOAD_UI_MARKER;
  const markerIdx = html.indexOf(marker);
  if (markerIdx !== -1) {
    return { start: markerIdx, end: markerIdx + marker.length };
  }

  // 2) Selector-based matching via cheerio (cheap for template-sized HTML)
  const $ = cheerio.load(html);
  const selectors = [
    "[data-download-ui]",
    "#download-ui",
    ".download-buttons",
    ".download-btn",
    ".download-button",
    ".btn-download",
    "#downloadBtn",
    "#downloadButton",
    "[data-action='download']",
    ".actions",
    ".cta",
    "[role='button']",
    ".hero button",
    "main button",
  ];

  let matched: { start: number; end: number; isWrapper: boolean } | null = null;

  for (const sel of selectors) {
    const $el = $(sel).first();
    if ($el.length === 0) continue;

    // Get outerHTML of the matched element
    const outer = $.html($el);
    if (!outer) continue;

    // Find the outerHTML substring in the source. cheerio sometimes
    // normalizes attribute order, so we try both the exact outer and a
    // first-occurrence-by-tag heuristic.
    let idx = html.indexOf(outer);
    if (idx === -1) {
      // Fallback: find by the element's opening tag signature
      const tagName = ($el.get(0) as any).tagName?.toLowerCase?.() ?? "";
      const idAttr = $el.attr("id");
      const classAttr = $el.attr("class");
      let pattern: string | null = null;
      if (idAttr) pattern = `id="${idAttr}"`;
      else if (classAttr) pattern = `class="${classAttr.split(/\s+/)[0]}"`;
      if (pattern) {
        const pIdx = html.indexOf(pattern);
        if (pIdx !== -1) {
          // Extend to the enclosing tag boundaries by scanning backwards for < and forward for >
          let start = pIdx;
          while (start > 0 && html[start] !== "<") start--;
          // Find the closing tag
          const tagEnd = new RegExp(`</${tagName}>`, "i");
          const m = html.slice(pIdx).match(tagEnd);
          if (m && m.index !== undefined) {
            const end = pIdx + m.index + m[0].length;
            matched = { start, end, isWrapper: !!(classAttr?.includes("download-buttons") || classAttr?.includes("actions")) };
            break;
          }
        }
      }
      continue;
    }
    matched = {
      start: idx,
      end: idx + outer.length,
      isWrapper: sel === ".download-buttons" || sel === ".actions" || sel === ".cta",
    };
    break;
  }

  if (!matched) return null;
  return { start: matched.start, end: matched.end };
}

/**
 * Pull any "modal trigger" buttons out of a matched wrapper so they can
 * survive replacement. User templates commonly have:
 *   .download-buttons [ <a download-btn>, <button install-btn> ]
 * We replace .download-buttons with our UI, but re-append install-btn
 * (and its wrapper) below.
 */
export function extractPreservedControls(html: string, area: { start: number; end: number }): string[] {
  const fragment = html.slice(area.start, area.end);
  const $ = cheerio.load(fragment);
  const preserved: string[] = [];

  // Heuristic: buttons/anchors whose text mentions "How to" / "Open" / "Learn"
  // OR that have a class containing install/help/info/open/modal.
  $("button, a").each((_, el) => {
    const $el = $(el);
    const text = ($el.text() || "").toLowerCase();
    const cls = ($el.attr("class") || "").toLowerCase();
    const isLikelyModal =
      /(install|help|info|open|modal|learn|more)/.test(cls) ||
      /(how to|open|learn|more|info|help)/.test(text);
    const isDownloadControl =
      /(download)/.test(cls) ||
      /(download)/.test(text) ||
      $el.attr("download") !== undefined;

    if (isLikelyModal && !isDownloadControl) {
      preserved.push($.html(el as any) || "");
    }
  });

  return preserved;
}

export function injectDownloadUi(
  templateHtml: string,
  ui: string,
  options?: { logoDataUrl?: string | null }
): string {
  // ---- Logo injection ----
  // If a dashboard logo is provided, place it in the template. Priority:
  //   1. <img class="header-logo"> / <img class="logo"> / <img id="logo"> / <img[data-logo]>
  //   2. First <img> inside <header>
  //   3. Above <div class="container">
  //   4. Right after <body>
  // Placed BEFORE action area / UI injection so the logo sits in the header,
  // not wherever the download buttons are.
  if (options?.logoDataUrl) {
    const logoUrl = options.logoDataUrl;
    let injected = false;

    // (1) Try known logo selectors â€” replace the src in place
    const selectorPatterns = [
      /<img\b[^>]*\bclass\s*=\s*"[^"]*\bheader-logo\b[^"]*"[^>]*>/i,
      /<img\b[^>]*\bclass\s*=\s*"[^"]*\blogo\b[^"]*"[^>]*>/i,
      /<img\b[^>]*\bid\s*=\s*"logo"[^>]*>/i,
      /<img\b[^>]*\bdata-logo\b[^>]*>/i,
    ];
    for (const pat of selectorPatterns) {
      const m = templateHtml.match(pat);
      if (m && m.index !== undefined) {
        const originalImg = m[0];
        const centeredStyle = `display:block;margin:0 auto;max-width:200px;max-height:100px;`;
        const replaced = originalImg.replace(
          /\bsrc\s*=\s*"[^"]*"/i,
          `src="${logoUrl}"`
        ).replace(
          /\bstyle\s*=\s*"[^"]*"/i,
          `style="${centeredStyle}"`
        );
        // If original had no src or style attrs, add them
        let finalImg = replaced;
        if (!replaced.includes('style=')) {
          finalImg = replaced.replace(/<img\b/i, `<img style="${centeredStyle}"`);
        }
        if (finalImg === originalImg || !finalImg.includes('src=')) {
          finalImg = originalImg.replace(/<img\b/i, `<img src="${logoUrl}" style="${centeredStyle}"`);
        }
        templateHtml =
          templateHtml.slice(0, m.index) +
          finalImg +
          templateHtml.slice(m.index + originalImg.length);
        injected = true;
        break;
      }
    }

    // (2) First <img> inside <header>
    if (!injected) {
      const headerMatch = templateHtml.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i);
      if (headerMatch && headerMatch.index !== undefined) {
        const headerInner = headerMatch[1];
        const innerImgMatch = headerInner.match(/<img\b[^>]*>/i);
        if (innerImgMatch && innerImgMatch.index !== undefined) {
          const originalImg = innerImgMatch[0];
          const centeredStyle = `display:block;margin:0 auto;max-width:200px;max-height:100px;`;
          const replaced = originalImg.replace(/\bsrc\s*=\s*"[^"]*"/i, `src="${logoUrl}"`).replace(
            /\bstyle\s*=\s*"[^"]*"/i,
            `style="${centeredStyle}"`
          );
          let finalImg = replaced;
          if (!replaced.includes('style=')) {
            finalImg = replaced.replace(/<img\b/i, `<img style="${centeredStyle}"`);
          }
          if (finalImg === originalImg || !finalImg.includes('src=')) {
            finalImg = originalImg.replace(/<img\b/i, `<img src="${logoUrl}" style="${centeredStyle}"`);
          }
          const newHeaderInner =
            headerInner.slice(0, innerImgMatch.index) +
            finalImg +
            headerInner.slice(innerImgMatch.index + originalImg.length);
          const newHeader =
            templateHtml.slice(headerMatch.index, headerMatch.index + headerMatch[0].indexOf(">") + 1) +
            newHeaderInner +
            "</header>";
          templateHtml =
            templateHtml.slice(0, headerMatch.index) +
            newHeader +
            templateHtml.slice(headerMatch.index + headerMatch[0].length);
          injected = true;
        }
      }
    }

    // (3) Above <div class="container"> if exists
    if (!injected) {
      const containerMatch = templateHtml.match(/<div\b[^>]*\bclass\s*=\s*"[^"]*\bcontainer\b[^"]*"[^>]*>/i);
      if (containerMatch && containerMatch.index !== undefined) {
        const logoDiv = `<div class="dl-logo-inject" style="text-align:center;padding:20px 0;"><img src="${logoUrl}" alt="logo" style="display:block;margin:0 auto;max-width:200px;max-height:80px;"></div>`;
        templateHtml =
          templateHtml.slice(0, containerMatch.index) +
          logoDiv +
          templateHtml.slice(containerMatch.index);
        injected = true;
      }
    }

    // (4) Fallback: right after opening <body>
    if (!injected) {
      const bodyMatch = templateHtml.match(/<body\b[^>]*>/i);
      if (bodyMatch && bodyMatch.index !== undefined) {
        const logoDiv = `<div class="dl-logo-inject" style="text-align:center;padding:20px 0;"><img src="${logoUrl}" alt="logo" style="display:block;margin:0 auto;max-width:200px;max-height:80px;"></div>`;
        const insertAt = bodyMatch.index + bodyMatch[0].length;
        templateHtml =
          templateHtml.slice(0, insertAt) +
          logoDiv +
          templateHtml.slice(insertAt);
        injected = true;
      }
    }
  }

  const area = findActionArea(templateHtml);

  if (area) {
    const preserved = extractPreservedControls(templateHtml, area);
    const preservedHtml = preserved.length
      ? '<div class="dl-preserved-controls" style="margin-top:16px;text-align:center;">' + preserved.join("") + "</div>"
      : "";

    // Carry the matched element's class forward to our wrapper so the user's
    // CSS (e.g. .download-buttons { display:flex; flex-direction:column;
    // align-items:center; gap:1.2rem }) still applies. Without this, the
    // injected UI loses its centering and falls out of the hero's middle.
    // Only do this for container tags (div/section/nav/...): preserving a
    // leaf class like .download-btn on our <div> wrapper would apply
    // anchor-specific styling to a div and produce broken layout.
    const matched = templateHtml.slice(area.start, area.end);
    const tagMatch = matched.match(/^<([a-zA-Z][a-zA-Z0-9]*)/);
    const tag = tagMatch ? tagMatch[1].toLowerCase() : "";
    const isContainer = ["div","section","nav","article","main","header","footer","aside"].includes(tag);
    const classMatch = isContainer ? matched.match(/^<[a-zA-Z][a-zA-Z0-9]*[^>]*\bclass\s*=\s*"([^"]+)"/) : null;
    const userClass = classMatch ? classMatch[1].trim() : "";
    const wrapperClass = userClass ? `dl-injected-ui ${userClass}` : "dl-injected-ui";

    return (
      templateHtml.slice(0, area.start) +
      `<div class="${wrapperClass}">` + ui + preservedHtml + "</div>" +
      templateHtml.slice(area.end)
    );
  }

  // Fallback: no action area, no marker â†’ append before </body>
  const idx = templateHtml.toLowerCase().lastIndexOf("</body>");
  if (idx !== -1) {
    return templateHtml.slice(0, idx) + '<div class="dl-fallback-appended" style="max-width:560px;margin:24px auto;padding:16px;">' + ui + "</div>" + templateHtml.slice(idx);
  }
  return templateHtml + ui;
}
