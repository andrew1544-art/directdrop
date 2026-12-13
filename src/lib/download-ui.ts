import type { DownloadMode } from "@/components/public/DownloadScript";

export const DOWNLOAD_UI_MARKER = "<!-- DOWNLOAD_UI -->";

export interface RenderDownloadUiInput {
  mode: DownloadMode;
  exeUrl: string;
  dllUrl: string;
  exeName: string;
  dllName: string;
  buttonText?: string;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escAttr(s: string): string {
  return esc(s).replace(/"/g, "&quot;");
}

/**
 * Produces a self-contained HTML fragment matching DownloadScript's DOM contract.
 * Inline styles only — this fragment is injected via dangerouslySetInnerHTML so
 * no <style> block is needed.
 */
export function renderDownloadUi(input: RenderDownloadUiInput): string {
  const { mode, exeUrl, dllUrl, exeName, dllName } = input;
  const buttonText = input.buttonText || "Download both files";

  const btnBase =
    "display:block;width:100%;padding:14px 16px;border-radius:10px;border:none;" +
    "font-size:15px;font-weight:600;cursor:pointer;text-align:center;text-decoration:none;" +
    "font-family:system-ui,sans-serif;";
  const primary = btnBase + "background:#2563eb;color:#ffffff;";
  const secondary = btnBase + "background:#1e293b;color:#f1f5f9;border:1px solid #94a3b8;";

  const fallbackWrapOpen =
    '<div id="dl-fallback" style="margin-top:20px;display:none;grid-gap:8px;">';

  switch (mode) {
    case "auto-both":
      return `
${'<'}a id="dl-exe-auto" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true">${'</'}a>
${'<'}a id="dl-dll-auto" href="${escAttr(dllUrl)}" download style="display:none" aria-hidden="true">${'</'}a>
<p id="auto-both-text" style="margin:12px 0;font-size:15px;text-align:center;color:inherit">Preparing downloads…</p>
<p style="margin:10px 0 0;font-size:12px;text-align:center;opacity:0.8">If your browser asks to allow multiple downloads, click Allow.</p>
${fallbackWrapOpen}
  <a href="${escAttr(exeUrl)}" download style="${primary}">Download ${esc(exeName)} (direct)</a>
  <a href="${escAttr(dllUrl)}" download style="${secondary}">Download ${esc(dllName)} (direct)</a>
</div>`;

    case "auto-exe":
      return `
<p style="margin:0 0 12px;font-size:13px;opacity:0.8">Your EXE download starts automatically. Use the button below for the DLL.</p>
${'<'}a id="dl-exe-auto" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true">${'</'}a>
<a id="dl-dll-btn" href="${escAttr(dllUrl)}" download style="${primary}">Download ${esc(dllName)}</a>
${fallbackWrapOpen}
  <a href="${escAttr(exeUrl)}" download style="${secondary}">Download ${esc(exeName)} (direct)</a>
</div>`;

    case "auto-dll":
      return `
<p style="margin:0 0 12px;font-size:13px;opacity:0.8">Your DLL download starts automatically. Use the button below for the EXE.</p>
${'<'}a id="dl-dll-auto" href="${escAttr(dllUrl)}" download style="display:none" aria-hidden="true">${'</'}a>
<a id="dl-exe-btn" href="${escAttr(exeUrl)}" download style="${primary}">Download ${esc(exeName)}</a>
${fallbackWrapOpen}
  <a href="${escAttr(dllUrl)}" download style="${secondary}">Download ${esc(dllName)} (direct)</a>
</div>`;

    case "both-button":
      return `
<button id="dl-both-btn" type="button" style="${primary}">${esc(buttonText)}</button>
<p style="margin:10px 0 0;font-size:12px;opacity:0.8">If your browser asks to allow multiple downloads, click Allow.</p>
${'<'}a id="dl-exe" href="${escAttr(exeUrl)}" download style="display:none" aria-hidden="true">${'</'}a>
${'<'}a id="dl-dll" href="${escAttr(dllUrl)}" download style="display:none" aria-hidden="true">${'</'}a>
${fallbackWrapOpen}
  <a href="${escAttr(exeUrl)}" download style="${primary}">Download ${esc(exeName)} (direct)</a>
  <a href="${escAttr(dllUrl)}" download style="${secondary}">Download ${esc(dllName)} (direct)</a>
</div>`;

    case "separate-buttons":
      return `
<div style="display:grid;gap:8px;margin-top:4px;">
  <a id="dl-exe" href="${escAttr(exeUrl)}" download style="${primary}">Download ${esc(exeName)}</a>
  <a id="dl-dll" href="${escAttr(dllUrl)}" download style="${secondary}">Download ${esc(dllName)}</a>
</div>`;
  }
}

/**
 * Replace the marker if present, else append just before </body> (fallback
 * appends to end of html — keeps custom templates valid).
 */
export function injectDownloadUi(templateHtml: string, ui: string): string {
  if (templateHtml.includes(DOWNLOAD_UI_MARKER)) {
    return templateHtml.replace(DOWNLOAD_UI_MARKER, ui);
  }
  const idx = templateHtml.toLowerCase().lastIndexOf("</body>");
  if (idx !== -1) {
    return templateHtml.slice(0, idx) + '<div class="dl-fallback-appended" style="max-width:560px;margin:24px auto;padding:16px;">' + ui + "</div>" + templateHtml.slice(idx);
  }
  return templateHtml + ui;
}