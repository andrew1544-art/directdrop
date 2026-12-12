import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getPublicShare, publicShareState, PublicShareError } from "@/lib/public-shares";
import { allowPublicRequest } from "@/lib/public-rate-limit";
import { headers } from "next/headers";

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
      <main style={{ background: colors.background, color: colors.text, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 480, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{message}</h1>
          <p style={{ color: colors.muted, margin: 0 }}>Contact the sender for a new link.</p>
        </div>
      </main>
    );
  }

  // Soft rate limit (best-effort on the page; the hard limit lives on the
  // API routes). Uses the same in-memory limiter as the API.
  {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0].trim()
            || h.get("x-real-ip")
            || "unknown";
    const limit = allowPublicRequest(ip, "page");
    if (!limit.allowed) {
      return (
        <main style={{ background: colors.background, color: colors.text, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
          <div style={{ maxWidth: 480, textAlign: "center" }}>
            <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Too many requests</h1>
            <p style={{ color: colors.muted, margin: 0 }}>
              Please wait a minute and reload this page.
            </p>
          </div>
        </main>
      );
    }
  }

  // Password-protected shares are not yet supported (Block 3C, Option B).
  // Refuse here so the download URLs are never rendered into the response.
  if (share.access_mode === "password") {
    return (
      <main style={{ background: colors.background, color: colors.text, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 480, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Password-protected shares are coming soon</h1>
          <p style={{ color: colors.muted, margin: 0 }}>
            This link is protected. Contact the sender for an unprotected link.
          </p>
        </div>
      </main>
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

  return (
    <main style={{ background: colors.background, color: colors.text, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ width: "100%", maxWidth: 560, background: colors.surface, borderRadius: 16, padding: 28 }}>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{headline}</h1>
        <p style={{ color: colors.muted, margin: "0 0 20px", lineHeight: 1.5 }}>{subheadline}</p>

        {demoMode && (
          <p style={{ background: "#fef3c7", color: "#78350f", padding: "10px 14px", borderRadius: 8, margin: "0 0 16px", fontSize: 13 }}>
            Warning: demo instance — uploaded files are not virus-scanned. Do not distribute real files from this page.
          </p>
        )}

        <button
          id="dl-btn"
          type="button"
          style={{ display: "block", width: "100%", padding: "14px 16px", borderRadius: 10, border: "none", background: colors.accent, color: colors.accentText, fontSize: 15, fontWeight: 600, cursor: "pointer" }}
        >
          {buttonText}
        </button>
        <p style={{ color: colors.muted, margin: "10px 0 0", fontSize: 12 }}>
          If your browser asks to allow multiple downloads, click Allow ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â both files will download.
        </p>

        <div style={{ marginTop: 20, display: "grid", gap: 8 }}>
          {hasExe && (
            <a id="dl-exe" href={exeUrl} download style={{ display: "block", padding: "10px 14px", borderRadius: 8, background: colors.accent, color: colors.accentText, textAlign: "center", textDecoration: "none", fontSize: 14, fontWeight: 600 }}>
              Download {exeName} (direct)
            </a>
          )}
          {hasDll && (
            <a id="dl-dll" href={dllUrl} download style={{ display: "block", padding: "10px 14px", borderRadius: 8, background: colors.surface, color: colors.text, textAlign: "center", textDecoration: "none", fontSize: 14, fontWeight: 600, border: `1px solid ${colors.muted}` }}>
              Download {dllName} (direct)
            </a>
          )}
        </div>

        {footerText && (
          <p style={{ color: colors.muted, margin: "20px 0 0", fontSize: 12 }}>{footerText}</p>
        )}
      </div>

      <script dangerouslySetInnerHTML={{ __html: `
        (function(){
          var btn = document.getElementById('dl-btn');
          var exe = document.getElementById('dl-exe');
          var dll = document.getElementById('dl-dll');
          if (!btn || !exe || !dll) return;
          function trigger(a){ var t=document.createElement('a'); t.href=a.href; t.download=a.getAttribute('download')||''; t.style.display='none'; document.body.appendChild(t); t.click(); t.remove(); }
          btn.addEventListener('click', function(){
            btn.disabled = true;
            btn.textContent = 'Downloading file 1 of 2ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦';
            trigger(exe);
            setTimeout(function(){
              btn.textContent = 'Downloading file 2 of 2ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¦';
              trigger(dll);
              setTimeout(function(){ btn.textContent = 'Done ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â see links below if any file did not start'; }, 1000);
            }, 900);
          });
        })();
      ` }} />
    </main>
  );
}

/* Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ public landing wrapper: stream under Suspense (cacheComponents-safe) Ã¢â€â‚¬Ã¢â€â‚¬ */
function LandingSkeleton() {
  return (
    <main style={{ background: "#0f172a", minHeight: "100vh", display: "flex",
                   alignItems: "center", justifyContent: "center", padding: 24,
                   fontFamily: "system-ui, sans-serif" }}>
      <p style={{ color: "#94a3b8" }}>LoadingÃ¢â‚¬Â¦</p>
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