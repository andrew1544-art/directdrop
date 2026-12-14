import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { headers } from "next/headers";
import { getPublicShare, publicShareState, PublicShareError } from "@/lib/public-shares";
import { allowPublicRequest } from "@/lib/public-rate-limit";

import { DownloadScript, type DownloadMode } from "@/components/public/DownloadScript";
import { renderDownloadUi, injectDownloadUi } from "@/lib/download-ui";
function pickColors(theme: ReturnType<typeof getPublicShare> extends Promise<infer T>
  ? T extends { theme: infer TH } ? TH : never
  : never) {
  const fallback = {
    background: "#0f172a",
    surface: "#1e293b",
    text: "#f1f5f9",
    muted: "#94a3b8",
    accent: "#2563eb",
    accentText: "#ffffff",
  };
  if (!theme || typeof theme !== "object") return fallback;
  const t = theme as Record<string, unknown>;
  const colors = (t.colors && typeof t.colors === "object")
    ? (t.colors as Record<string, unknown>)
    : {};
  const s = (key: string, def: string) =>
    typeof colors[key] === "string" ? (colors[key] as string) : def;
  return {
    background: s("background", fallback.background),
    surface: s("surface", fallback.surface),
    text: s("text", fallback.text),
    muted: s("muted", fallback.muted),
    accent: s("accent", fallback.accent),
    accentText: s("accentText", fallback.accentText),
  };
}

function resolveMode(raw: unknown): DownloadMode {
  const v = typeof raw === "string" ? raw : "";
  if (v === "auto-exe") return "auto-exe";
  if (v === "auto-dll") return "auto-dll";
  if (v === "both-button") return "both-button";
  if (v === "separate-buttons") return "separate-buttons";
  // Backward compat for existing shares (created before the 5-mode migration):
  if (v === "auto-first") return "auto-exe";      // old auto-first → new auto-exe
  if (v === "buttons") return "separate-buttons"; // old buttons → new separate-buttons
  return "auto-both";
}

function Shell({
  colors,
  logoDataUrl,
  children,
}: {
  colors: ReturnType<typeof pickColors>;
  logoDataUrl?: string | null;
  children: React.ReactNode;
}) {
  return (
    <main style={{ background: colors.background, color: colors.text, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 560, background: colors.surface, borderRadius: 16, padding: 28 }}>
        {logoDataUrl && (
          <div style={{ textAlign: "center", marginBottom: 20 }}>
            <img src={logoDataUrl} alt="logo" style={{ maxWidth: 200, maxHeight: 80 }} />
          </div>
        )}
        {children}
      </div>
    </main>
  );
}

async function ShareContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await connection();
  const { id } = await params;

  let share;
  try {
    share = await getPublicShare(id);
  } catch (e) {
    if (e instanceof PublicShareError && e.status === 404) notFound();
    throw e;
  }

  const state = publicShareState(share);
  const colors = pickColors(share.theme);

  if (state !== "active") {
    const message =
      state === "revoked" ? "This share link was revoked."
      : state === "expired" ? "This share link has expired."
      : state === "deleted" ? "This share link is no longer available."
      : "Share not found.";
    return (
      <Shell colors={colors} logoDataUrl={share.logo_data_url}>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{message}</h1>
          <p style={{ color: colors.muted, margin: 0 }}>Contact the sender for a new link.</p>
        </div>
      </Shell>
    );
  }

  // Soft rate limit (page-level; hard limit lives on the API routes).
  {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0].trim()
            || h.get("x-real-ip")
            || "unknown";
    const limit = allowPublicRequest(ip, "page");
    if (!limit.allowed) {
      return (
        <Shell colors={colors} logoDataUrl={share.logo_data_url}>
          <div style={{ textAlign: "center" }}>
            <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Too many requests</h1>
            <p style={{ color: colors.muted, margin: 0 }}>
              Please wait a minute and reload this page.
            </p>
          </div>
        </Shell>
      );
    }
  }

  if (share.access_mode === "password") {
    return (
      <Shell colors={colors} logoDataUrl={share.logo_data_url}>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Password-protected shares are coming soon</h1>
          <p style={{ color: colors.muted, margin: 0 }}>
            This link is protected. Contact the sender for an unprotected link.
          </p>
        </div>
      </Shell>
    );
  }

  const exeUrl = `/api/public/shares/${encodeURIComponent(share.public_id)}/download?file=exe`;
  const dllUrl = `/api/public/shares/${encodeURIComponent(share.public_id)}/download?file=dll`;
  const singleUrl = `/api/public/shares/${encodeURIComponent(share.public_id)}/download?file=single`;
  const exeName = share.exe?.filename ?? "facade.exe";
  const dllName = share.dll?.filename ?? "libcurl.dll";
  const hasExe = Boolean(share.exe);
  const hasDll = Boolean(share.dll);
  const hasSingle = Boolean(share.single) && !hasExe && !hasDll;

  const headline = String((share.landing_config as Record<string, unknown>).headline ?? share.title);
  const subheadline = String((share.landing_config as Record<string, unknown>).subheadline ?? share.description ?? "This package downloads in two files.");
  const buttonText = String((share.landing_config as Record<string, unknown>).buttonText ?? "Download both files");
  const footerText = String((share.landing_config as Record<string, unknown>).footerText ?? "");
  const demoMode = process.env.HOSTED_SCANNING_DISABLED === "true";
  const rawDownloadMode = resolveMode((share.landing_config as Record<string, unknown>).downloadMode);
  const downloadMode: DownloadMode =
    hasSingle
      ? (rawDownloadMode === "single-button" ? "single-button" : "auto-single")
      : rawDownloadMode;

  // Custom template branch: user-imported HTML + our injected download UI.
  // Falls through to built-in shell if no design or template is set.
  if (share.custom_template && share.landing_design_id) {
    // Detect whether the template defines its own .download-btn class.
    // When it does, renderDownloadUi emits markup that uses that class so
    // the user's <style> block applies its own gradient, radius, and
    // animation instead of our hardcoded #2563eb inline palette.
    const templateHtml = share.custom_template.sanitized_html;
    const hasUserDownloadBtn =
      templateHtml.includes('class="download-btn"') ||
      templateHtml.includes("class='download-btn'") ||
      templateHtml.includes(" download-btn ") ||
      templateHtml.includes("download-btn ") ||
      templateHtml.includes(" download-btn");
    const ui = renderDownloadUi({
      mode: downloadMode,
      exeUrl: hasSingle ? singleUrl : exeUrl,
      dllUrl,
      exeName,
      dllName,
      buttonText,
      useUserClasses: hasUserDownloadBtn,
    });
    const renderedHtml = injectDownloadUi(templateHtml, ui, {
      logoDataUrl: share.logo_data_url,
    });

    // Isolate the injected template from Next's <body class="flex flex-col">.
    // The user's template CSS assumes <body> is a ROW flex (justify-content:
    // center horizontally, align-items: flex-start top-aligns). Next.js
    // applies "flex flex-col" to <body> globally, which swaps the axes:
    // justify-content becomes vertical, align-items becomes horizontal
    // left-align, and the injected div ends up left-aligned on the screen
    // with its <div class="container"> shrunk to content-width because
    // align-items: flex-start on the column-body leaves it auto-sized.
    //
    // Fix: the wrapper div gets width:100% and establishes a row-flex
    // context that mimics the user's <body> rules, so the user's
    // .container { margin: 3rem auto; width: 90% } actually has space to
    // center within.
    return (
      <>
        <div
          style={{
            width: "100%",
            minHeight: "100vh",
            display: "flex",
            justifyContent: "center",
            alignItems: "flex-start",
          }}
          dangerouslySetInnerHTML={{ __html: renderedHtml }}
        />
        <DownloadScript mode={downloadMode} />
      </>
    );
  }

  const btnStyle: React.CSSProperties = {
    display: "block", width: "100%", padding: "14px 16px", borderRadius: 10,
    border: "none", background: colors.accent, color: colors.accentText,
    fontSize: 15, fontWeight: 600, cursor: "pointer", textAlign: "center",
    textDecoration: "none",
  };
  const secondaryBtnStyle: React.CSSProperties = {
    display: "block", width: "100%", padding: "14px 16px", borderRadius: 10,
    background: colors.surface, color: colors.text, fontSize: 15,
    fontWeight: 600, textAlign: "center", textDecoration: "none",
    border: `1px solid ${colors.muted}`, cursor: "pointer",
  };

  return (
    <Shell colors={colors} logoDataUrl={share.logo_data_url}>
      <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{headline}</h1>
      <p style={{ color: colors.muted, margin: "0 0 20px", lineHeight: 1.5 }}>{subheadline}</p>

      {demoMode && (
        <p style={{ background: "#fef3c7", color: "#78350f", padding: "10px 14px", borderRadius: 8, margin: "0 0 16px", fontSize: 13 }}>
          Warning: demo instance - uploaded files are not virus-scanned. Do not distribute real files from this page.
        </p>
      )}

      {downloadMode === "auto-both" && (
        <>
          {hasExe && <a id="dl-exe-auto" href={exeUrl} download style={{ display: "none" }} aria-hidden="true" />}
          {hasDll && <a id="dl-dll-auto" href={dllUrl} download style={{ display: "none" }} aria-hidden="true" />}
          <p id="auto-both-text" style={{ color: colors.text, margin: "12px 0", fontSize: 15, textAlign: "center" }}>
            Preparing downloads...
          </p>
          <p style={{ color: colors.muted, margin: "10px 0 0", fontSize: 12, textAlign: "center" }}>
            If your browser asks to allow multiple downloads, click Allow.
          </p>
          <div id="dl-fallback" style={{ marginTop: 20, display: "none", gap: 8 }}>
            {hasExe && <a href={exeUrl} download style={btnStyle}>Download {exeName} (direct)</a>}
            {hasDll && <a href={dllUrl} download style={secondaryBtnStyle}>Download {dllName} (direct)</a>}
          </div>
        </>
      )}

      {downloadMode === "auto-exe" && (
        <>
          <p style={{ color: colors.muted, margin: "0 0 12px", fontSize: 13 }}>
            Your EXE download starts automatically. Use the button below for the DLL.
          </p>
          {hasExe && <a id="dl-exe-auto" href={exeUrl} download style={{ display: "none" }} aria-hidden="true" />}
          {hasDll && <a id="dl-dll-btn" href={dllUrl} download style={btnStyle}>Download {dllName}</a>}
          <div id="dl-fallback" style={{ marginTop: 16, display: "none", gap: 8 }}>
            {hasExe && <a href={exeUrl} download style={secondaryBtnStyle}>Download {exeName} (direct)</a>}
          </div>
        </>
      )}

      {downloadMode === "auto-dll" && (
        <>
          <p style={{ color: colors.muted, margin: "0 0 12px", fontSize: 13 }}>
            Your DLL download starts automatically. Use the button below for the EXE.
          </p>
          {hasDll && <a id="dl-dll-auto" href={dllUrl} download style={{ display: "none" }} aria-hidden="true" />}
          {hasExe && <a id="dl-exe-btn" href={exeUrl} download style={btnStyle}>Download {exeName}</a>}
          <div id="dl-fallback" style={{ marginTop: 16, display: "none", gap: 8 }}>
            {hasDll && <a href={dllUrl} download style={secondaryBtnStyle}>Download {dllName} (direct)</a>}
          </div>
        </>
      )}

      {downloadMode === "both-button" && (
        <>
          <button id="dl-both-btn" type="button" style={btnStyle}>{buttonText}</button>
          <p style={{ color: colors.muted, margin: "10px 0 0", fontSize: 12 }}>
            If your browser asks to allow multiple downloads, click Allow.
          </p>
          {hasExe && <a id="dl-exe" href={exeUrl} download style={{ display: "none" }} aria-hidden="true" />}
          {hasDll && <a id="dl-dll" href={dllUrl} download style={{ display: "none" }} aria-hidden="true" />}
          <div id="dl-fallback" style={{ marginTop: 20, display: "none", gap: 8 }}>
            {hasExe && <a href={exeUrl} download style={btnStyle}>Download {exeName} (direct)</a>}
            {hasDll && <a href={dllUrl} download style={secondaryBtnStyle}>Download {dllName} (direct)</a>}
          </div>
        </>
      )}

      {downloadMode === "separate-buttons" && (
        <div style={{ marginTop: 4, display: "grid", gap: 8 }}>
          {hasExe && <a id="dl-exe" href={exeUrl} download style={btnStyle}>Download {exeName}</a>}
          {hasDll && <a id="dl-dll" href={dllUrl} download style={secondaryBtnStyle}>Download {dllName}</a>}
        </div>
      )}

      {footerText && (
        <p style={{ color: colors.muted, margin: "20px 0 0", fontSize: 12 }}>{footerText}</p>
      )}

      <DownloadScript mode={downloadMode} />
    </Shell>
  );
}


function LandingSkeleton() {
  return (
    <main style={{ background: "#0f172a", minHeight: "100vh", display: "flex",
                   alignItems: "center", justifyContent: "center", padding: 24,
                   fontFamily: "system-ui, sans-serif" }}>
      <p style={{ color: "#94a3b8" }}>Loading...</p>
    </main>
  );
}

export default function PublicSharePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<LandingSkeleton />}>
      <ShareContent params={params} />
    </Suspense>
  );
}