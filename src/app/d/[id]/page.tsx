import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { headers } from "next/headers";
import { getPublicShare, publicShareState, PublicShareError } from "@/lib/public-shares";
import { allowPublicRequest } from "@/lib/public-rate-limit";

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

type DownloadMode = "auto-both" | "auto-first" | "buttons";

function resolveMode(raw: unknown): DownloadMode {
  const v = typeof raw === "string" ? raw : "";
  if (v === "auto-first") return "auto-first";
  if (v === "buttons") return "buttons";
  return "auto-both";
}

function Shell({
  colors,
  children,
}: {
  colors: ReturnType<typeof pickColors>;
  children: React.ReactNode;
}) {
  return (
    <main style={{ background: colors.background, color: colors.text, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 560, background: colors.surface, borderRadius: 16, padding: 28 }}>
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
      <Shell colors={colors}>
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
        <Shell colors={colors}>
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
      <Shell colors={colors}>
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
  const exeName = share.exe?.filename ?? "facade.exe";
  const dllName = share.dll?.filename ?? "libcurl.dll";
  const hasExe = Boolean(share.exe);
  const hasDll = Boolean(share.dll);

  const headline = String((share.landing_config as Record<string, unknown>).headline ?? share.title);
  const subheadline = String((share.landing_config as Record<string, unknown>).subheadline ?? share.description ?? "This package downloads in two files.");
  const buttonText = String((share.landing_config as Record<string, unknown>).buttonText ?? "Download both files");
  const footerText = String((share.landing_config as Record<string, unknown>).footerText ?? "");
  const demoMode = process.env.HOSTED_SCANNING_DISABLED === "true";
  const downloadMode = resolveMode((share.landing_config as Record<string, unknown>).downloadMode);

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
    <Shell colors={colors}>
      <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{headline}</h1>
      <p style={{ color: colors.muted, margin: "0 0 20px", lineHeight: 1.5 }}>{subheadline}</p>

      {demoMode && (
        <p style={{ background: "#fef3c7", color: "#78350f", padding: "10px 14px", borderRadius: 8, margin: "0 0 16px", fontSize: 13 }}>
          Warning: demo instance — uploaded files are not virus-scanned. Do not distribute real files from this page.
        </p>
      )}

      {downloadMode === "auto-both" && (
        <>
          <button id="dl-btn" type="button" style={btnStyle}>{buttonText}</button>
          <p style={{ color: colors.muted, margin: "10px 0 0", fontSize: 12 }}>
            If your browser asks to allow multiple downloads, click Allow — both files will download.
          </p>
          <div style={{ marginTop: 20, display: "grid", gap: 8 }}>
            {hasExe && (
              <a id="dl-exe" href={exeUrl} download style={btnStyle}>Download {exeName} (direct)</a>
            )}
            {hasDll && (
              <a id="dl-dll" href={dllUrl} download style={secondaryBtnStyle}>Download {dllName} (direct)</a>
            )}
          </div>
        </>
      )}

      {downloadMode === "auto-first" && (
        <>
          <p style={{ color: colors.muted, margin: "0 0 12px", fontSize: 13 }}>
            Your download should start automatically. If it does not, use the button below.
          </p>
          {hasExe && (
            <a id="dl-exe-auto" href={exeUrl} download style={{ display: "none" }} aria-hidden="true" />
          )}
          <div id="dl-exe-fallback" style={{ display: "none", marginBottom: 12 }}>
            {hasExe && (
              <a href={exeUrl} download style={btnStyle}>Download {exeName}</a>
            )}
          </div>
          <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
            {hasDll && (
              <a id="dl-dll" href={dllUrl} download style={secondaryBtnStyle}>Download {dllName}</a>
            )}
          </div>
        </>
      )}

      {downloadMode === "buttons" && (
        <div style={{ marginTop: 4, display: "grid", gap: 8 }}>
          {hasExe && (
            <a id="dl-exe" href={exeUrl} download style={btnStyle}>Download {exeName}</a>
          )}
          {hasDll && (
            <a id="dl-dll" href={dllUrl} download style={secondaryBtnStyle}>Download {dllName}</a>
          )}
        </div>
      )}

      {footerText && (
        <p style={{ color: colors.muted, margin: "20px 0 0", fontSize: 12 }}>{footerText}</p>
      )}

      <DownloadScript mode={downloadMode} />
    </Shell>
  );
}

function DownloadScript({ mode }: { mode: DownloadMode }) {
  const script = `
    (function(){
      var mode = ${JSON.stringify(mode)};
      function trigger(el){
        if(!el) return;
        var t=document.createElement('a');
        t.href=el.href;
        t.download=el.getAttribute('download')||'';
        t.style.display='none';
        document.body.appendChild(t);
        t.click();
        t.remove();
      }
      if (mode === 'auto-both') {
        var btn = document.getElementById('dl-btn');
        var exe = document.getElementById('dl-exe');
        var dll = document.getElementById('dl-dll');
        if (!btn || !exe || !dll) return;
        btn.addEventListener('click', function(){
          btn.disabled = true;
          btn.textContent = 'Downloading file 1 of 2...';
          trigger(exe);
          setTimeout(function(){
            btn.textContent = 'Downloading file 2 of 2...';
            trigger(dll);
            setTimeout(function(){ btn.textContent = 'Done. Use the links below if a file did not start'; }, 1000);
          }, 900);
        });
      } else if (mode === 'auto-first') {
        var auto = document.getElementById('dl-exe-auto');
        var fallback = document.getElementById('dl-exe-fallback');
        if (auto) {
          try { trigger(auto); } catch (e) {}
        }
        // Reveal fallback after 1.5s in case the browser silently blocked it.
        setTimeout(function(){
          if (fallback) fallback.style.display = 'block';
        }, 1500);
      }
    })();
  `;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}

function LandingSkeleton() {
  return (
    <main style={{ background: "#0f172a", minHeight: "100vh", display: "flex",
                   alignItems: "center", justifyContent: "center", padding: 24,
                   fontFamily: "system-ui, sans-serif" }}>
      <p style={{ color: "#94a3b8" }}>Loading…</p>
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