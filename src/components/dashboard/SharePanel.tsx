"use client";

import { useEffect, useState } from "react";
import {
    Link2,
    RefreshCw,
    Ban,
    Trash2,
    Clock,
    QrCode,
    X,
} from "lucide-react";

type Share = {
    id: string;
    public_id: string;
    title: string;
    description: string;
    access_mode: string;
    expires_at: string;
    artifact_count: number;
    state: string;
    view_count: number;
    last_viewed_at: string | null;
};


/* Create share form (additive) */
function CreateShareForm({
  workspaceId,
  onCreated,
}: {
  workspaceId: string;
  onCreated: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState<{ publicUrl: string; qr: string } | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [exeId, setExeId] = useState("");
  const [dllId, setDllId] = useState("");
  const [themeId, setThemeId] = useState("");
  const [expiry, setExpiry] = useState("7d");
  const [access, setAccess] = useState<"public">("public");
  const [downloadMode, setDownloadMode] = useState<"auto-both" | "auto-exe" | "auto-dll" | "both-button" | "separate-buttons" | "auto-single" | "single-button">("auto-both");
  const [source, setSource] = useState<"pair" | "files" | "single">("pair");
  const [pairId, setPairId] = useState("");
  const [singleId, setSingleId] = useState("");

  const [artifacts, setArtifacts] = useState<Array<{ id: string; filename: string }>>([]);
  const [themes, setThemes] = useState<Array<{ id: string; name: string }>>([]);
  const [templates, setTemplates] = useState<Array<{ id: string; name: string; source: "builtin" | "custom" }>>([]);
  const [templateId, setTemplateId] = useState("");
  const [pairs, setPairs] = useState<Array<{ id: string; name: string; exe_artifact_id: string; dll_artifact_id: string; exe_filename: string; dll_filename: string }>>([]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [aRes, tRes, pRes, tplRes] = await Promise.all([
          fetch("/api/artifacts?workspaceId=" + encodeURIComponent(workspaceId), { cache: "no-store" }),
          fetch("/api/themes?workspaceId=" + encodeURIComponent(workspaceId), { cache: "no-store" }),
          fetch("/api/artifact-pairs?workspaceId=" + encodeURIComponent(workspaceId), { cache: "no-store" }),
          fetch("/api/templates?workspaceId=" + encodeURIComponent(workspaceId), { cache: "no-store" }),
        ]);
        if (aRes.ok) {
          const a = await aRes.json();
          if (active && Array.isArray(a.artifacts)) {
            setArtifacts(a.artifacts.map((x: any) => ({ id: x.id, filename: x.filename })));
          }
        }
        if (tRes.ok) {
          const t = await tRes.json();
          if (active && Array.isArray(t.themes)) {
            setThemes(t.themes.map((x: any) => ({ id: x.id, name: x.name })));
          }
        }
        if (tplRes.ok) {
          const tpl = await tplRes.json();
          if (active && Array.isArray(tpl.templates)) {
            setTemplates(tpl.templates.map((x: any) => ({
              id: x.id,
              name: x.name,
              source: x.source === "builtin" ? "builtin" : "custom",
            })));
          }
        }
        if (pRes.ok) {
          const p = await pRes.json();
          if (active && Array.isArray(p.pairs)) {
            setPairs(p.pairs.map((x: any) => ({
              id: x.id, name: x.name,
              exe_artifact_id: x.exe_artifact_id,
              dll_artifact_id: x.dll_artifact_id,
              exe_filename: x.exe_filename,
              dll_filename: x.dll_filename,
            })));
            // If pairs exist, default to pair mode; otherwise files mode.
            if (p.pairs.length > 0) setSource("pair");
            else setSource("files");
          } else if (active) {
            setSource("files");
          }
        } else if (active) {
          setSource("files");
        }
      } catch { /* ignore */ }
    })();
    return () => { active = false; };
  }, [workspaceId]);

  function expiresAt(): string | null {
    const now = Date.now();
    const map: Record<string, number | null> = { "1h": 3600000, "24h": 86400000, "7d": 604800000, "30d": 2592000000, "never": null };
    const ms = map[expiry];
    return ms == null ? null : new Date(now + ms).toISOString();
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErr(""); setOk(null);

    // Resolve artifact IDs based on the selected source. Sources:
    //   "pair"   -> 2 artifacts (exe_artifact_id + dll_artifact_id)
    //   "files"  -> 2 artifacts (exeId + dllId)
    //   "single" -> 1 artifact (any file type: zip, msi, exe, dll, ...)
    let resolvedArtifactIds: string[];
    let effectiveDownloadMode: typeof downloadMode;

    if (source === "pair") {
      const chosen = pairs.find(p => p.id === pairId);
      if (!chosen) { setErr("Pick a pair."); return; }
      resolvedArtifactIds = [chosen.exe_artifact_id, chosen.dll_artifact_id];
      effectiveDownloadMode = downloadMode;
    } else if (source === "files") {
      if (!exeId || !dllId) { setErr("Pick an EXE and a DLL."); return; }
      resolvedArtifactIds = [exeId, dllId];
      effectiveDownloadMode = downloadMode;
    } else {
      // "single"
      if (!singleId) { setErr("Pick a file."); return; }
      resolvedArtifactIds = [singleId];
      // Force one of the single-file modes; default auto-single
      effectiveDownloadMode =
        downloadMode === "single-button" ? "single-button" : "auto-single";
    }


    let landingDesignId: string | undefined;
    if (templateId) {
      if (templateId.startsWith("builtin:")) {
        setErr("Built-in templates must be copied first. Go to Templates → Use as starting point.");
        return;
      }
      const designRes = await fetch("/api/landing-designs?workspaceId=" + encodeURIComponent(workspaceId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          designType: "custom",
          name: `Share: ${title || "Untitled"}`.slice(0, 100),
          templateId,
        }),
      });
      const designData = await designRes.json();
      if (!designRes.ok) {
        setErr(designData.error || "Could not create landing design.");
        return;
      }
      landingDesignId = designData.id;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/shares?workspaceId=" + encodeURIComponent(workspaceId), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, description,
          artifactIds: resolvedArtifactIds,
          downloadMode: effectiveDownloadMode,
          // themeId intentionally omitted — picker is unscoped and themes table
          // may be empty, which trips the (workspace_id, theme_id) composite FK.
          // TODO: re-enable once themes are seeded per-workspace.
          accessMode: access,
          expiresAt: expiresAt(),
          ...(source === "pair" && pairId ? { pairId } : {}),
          ...(landingDesignId ? { landingDesignId } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) { setErr(data.error || "Create failed."); return; }
      const share = data.share;
      const publicUrl = (typeof window !== "undefined" ? window.location.origin : "") + "/d/" + share.public_id;
      const QR = (await import("qrcode")).default;
      const qr = await QR.toDataURL(publicUrl, { margin: 1, width: 240 });
      setOk({ publicUrl, qr });
      setTitle(""); setDescription(""); setExeId(""); setDllId(""); setSingleId(""); setThemeId(""); setTemplateId(""); setDownloadMode("auto-both"); setPairId("");
      onCreated();
    } catch { setErr("Create failed."); }
    finally { setBusy(false); }
  }

  const exeOptions = artifacts.filter(a => a.filename.toLowerCase().endsWith(".exe"));
  const dllOptions = artifacts.filter(a => a.filename.toLowerCase().endsWith(".dll"));

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-950 p-6 text-slate-100">
      <h2 className="text-xl font-semibold">Create share</h2>
      <form onSubmit={submit} className="space-y-3">
        <input className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required />
        <textarea className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" placeholder="Description (optional)" value={description} onChange={e => setDescription(e.target.value)} rows={2} />
        <div className="space-y-2">
          <label className="block text-xs text-slate-400">Share source</label>
          <div className="flex gap-2">
            <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm">
              <input type="radio" name="source" value="pair" checked={source === "pair"} onChange={() => setSource("pair")} disabled={busy || pairs.length === 0} />
              Pair
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm">
              <input type="radio" name="source" value="files" checked={source === "files"} onChange={() => setSource("files")} disabled={busy} />
              Individual files
            </label>
            <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm">
              <input type="radio" name="source" value="single" checked={source === "single"} onChange={() => setSource("single")} disabled={busy} />
              Single file
            </label>
          </div>
          {pairs.length === 0 && source === "pair" && (
            <p className="text-xs text-amber-300">No pairs yet - upload one in Artifacts, or use Individual files.</p>
          )}
        </div>

        {source === "pair" && (
          <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={pairId} onChange={e => setPairId(e.target.value)} required>
            <option value="">- pick pair -</option>
            {pairs.map(p => (
              <option key={p.id} value={p.id}>{p.name} - {p.exe_filename} + {p.dll_filename}</option>
            ))}
          </select>
        )}

        {source === "files" && (
          <>
          <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={exeId} onChange={e => setExeId(e.target.value)} required>
            <option value="">- pick EXE -</option>
            {exeOptions.map(a => <option key={a.id} value={a.id}>{a.filename}</option>)}
          </select>
          <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={dllId} onChange={e => setDllId(e.target.value)} required>
            <option value="">- pick DLL -</option>
            {dllOptions.map(a => <option key={a.id} value={a.id}>{a.filename}</option>)}
          </select>
          </>
        )}

        {source === "single" && (
          <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={singleId} onChange={e => setSingleId(e.target.value)} required>
            <option value="">- pick a file -</option>
            {artifacts.map(a => <option key={a.id} value={a.id}>{a.filename}</option>)}
          </select>
        )}
        <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={templateId} onChange={e => setTemplateId(e.target.value)}>
          <option value="">Template: none (built-in shell)</option>
          {templates.filter(t => t.source === "custom").map(t => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
          {templates.filter(t => t.source === "builtin").length > 0 && (
            <optgroup label="Built-in (clone first)">
              {templates.filter(t => t.source === "builtin").map(t => (
                <option key={t.id} value={t.id} disabled>{t.name}</option>
              ))}
            </optgroup>
          )}
        </select>
        <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={themeId} onChange={e => setThemeId(e.target.value)}>
          <option value="">Theme: default</option>
          {themes.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <div className="grid grid-cols-2 gap-3">
          <select className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={expiry} onChange={e => setExpiry(e.target.value)}>
            <option value="1h">Expires: 1 hour</option>
            <option value="24h">Expires: 24 hours</option>
            <option value="7d">Expires: 7 days</option>
            <option value="30d">Expires: 30 days</option>
          </select>
          <select className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={access} onChange={e => setAccess(e.target.value as "public")}>
            <option value="public">Access: public</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-slate-400 mb-1">Download behavior</label>
          <select className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2" value={downloadMode} onChange={e => setDownloadMode(e.target.value as "auto-both" | "auto-exe" | "auto-dll" | "both-button" | "separate-buttons" | "auto-single" | "single-button")}>
            <option value="auto-both">Auto-download both (no click)</option>
            <option value="auto-exe">Auto-download EXE, button for DLL</option>
            <option value="auto-dll">Auto-download DLL, button for EXE</option>
            <option value="both-button">One button downloads both</option>
            <option value="separate-buttons">Two separate buttons</option>
            <optgroup label="Single-file share (ZIP / MSI)">
              <option value="auto-single">Auto-download single file</option>
              <option value="single-button">Single button (user clicks)</option>
            </optgroup>
          </select>
        </div>
        {err && <p className="rounded-lg border border-red-900 bg-red-950 p-3 text-sm text-red-200">{err}</p>}
        <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50">
          {busy ? "Creating..." : "Create share"}
        </button>
      </form>
      {ok && (
        <div className="space-y-2 rounded-xl border border-emerald-800 bg-emerald-950/40 p-4 text-sm">
          <p className="font-semibold text-emerald-200">Share created</p>
          <div className="flex items-center gap-2">
            <input readOnly className="w-full rounded border border-slate-700 bg-slate-900 px-3 py-2 text-xs" value={ok.publicUrl} />
            <button type="button" className="rounded border border-slate-700 px-3 py-2 text-xs" onClick={() => navigator.clipboard?.writeText(ok.publicUrl)}>Copy</button>
          </div>
          <a href={ok.publicUrl} target="_blank" rel="noopener noreferrer" className="text-blue-300 underline text-xs">Open landing page</a>
          <div><img src={ok.qr} alt="QR" className="mt-2 rounded bg-white p-1" width={160} height={160} /></div>
        </div>
      )}
    </section>
  );
}

export default function SharePanel({
    workspaceId,
    role,
}: {
    workspaceId: string;
    role: string;
}) {
    const [shares,setShares] = useState<Share[]>([]);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [notice,setNotice] = useState("");
    const [revision,setRevision] = useState(0);

    const [confirmation,setConfirmation] = useState<{
        id: string;
        title: string;
        action: "revoke" | "delete";
    } | null>(null);

    const [qrShare,setQrShare] = useState<Share | null>(null);
    const [qrDataUrl,setQrDataUrl] = useState<string | null>(null);

    const canManage =
        role === "owner" || role === "admin";

    const query =
        "?workspaceId=" + encodeURIComponent(workspaceId);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        async function load() {
            try {
                const response = await fetch(
                    "/api/shares" + query,
                    {
                        cache: "no-store",
                        signal: controller.signal,
                    }
                );

                const result = await response.json();

                if (!response.ok) {
                    throw new Error(
                        result.error || "Share inventory failed."
                    );
                }

                if (active) {
                    setShares(result.shares);
                    setError("");
                }
            } catch (error) {
                if (active && !controller.signal.aborted) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Share inventory failed."
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void load();

        return () => {
            active = false;
            controller.abort();
        };
    }, [query,revision]);

    useEffect(() => {
        if (!qrShare) { setQrDataUrl(null); return; }
        let active = true;
        (async () => {
            const QR = (await import("qrcode")).default;
            const url = window.location.origin + "/d/" + qrShare.public_id;
            const dataUrl = await QR.toDataURL(url, { margin: 1, width: 240 });
            if (active) setQrDataUrl(dataUrl);
        })().catch(() => {});
        return () => { active = false; };
    }, [qrShare]);

    function refresh() {
        setLoading(true);
        setRevision(value => value + 1);
    }

    async function changeState() {
        if (!confirmation || !canManage || busy) return;

        const target = confirmation;

        setBusy(true);
        setError("");
        setNotice("");

        try {
            const response = await fetch(
                "/api/shares/state" + query,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        shareId: target.id,
                        action: target.action,
                    }),
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Share update failed."
                );
            }

            setNotice(
                target.action === "delete"
                    ? "Share deleted."
                    : "Share revoked."
            );

            setConfirmation(null);
            refresh();

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Share update failed."
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-950 p-6 text-slate-100">
            <CreateShareForm workspaceId={workspaceId} onCreated={refresh} />


            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-semibold">
                        Share management
                    </h2>
                    <p className="mt-1 text-sm text-slate-400">
                        Manage access, expiration and revocation.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={refresh}
                    disabled={busy || loading}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm disabled:opacity-50"
                >
                    <RefreshCw size={16} />
                    Refresh
                </button>
            </div>

            {error && (
                <p role="alert" className="rounded-lg border border-red-900 bg-red-950 p-3 text-sm text-red-200">
                    {error}
                </p>
            )}

            {notice && (
                <p role="status" className="rounded-lg border border-slate-700 p-3 text-sm">
                    {notice}
                </p>
            )}

            {confirmation && (
                <div className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5">
                    <h3 className="font-semibold">
                        Confirm {confirmation.action}
                    </h3>

                    <p className="text-sm text-slate-400">
                        Access to {confirmation.title} will be disabled.
                    </p>

                    <div className="flex gap-3">
                        <button
                            type="button"
                            onClick={() => void changeState()}
                            disabled={busy}
                            className="rounded-lg bg-red-700 px-4 py-2 text-sm disabled:opacity-50"
                        >
                            {busy ? "Processing..." : "Confirm"}
                        </button>

                        <button
                            type="button"
                            onClick={() => setConfirmation(null)}
                            disabled={busy}
                            className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {loading ? (
                <p className="text-sm text-slate-400">
                    Loading shares...
                </p>
            ) : shares.length === 0 ? (
                <div className="rounded-xl border border-slate-800 p-10 text-center">
                    <Link2 size={32} className="mx-auto mb-3 text-slate-500" />
                    <p>No shares available.</p>
                    <p className="mt-2 text-sm text-slate-400">
                        New shares require eligible artifacts.
                    </p>
                </div>
            ) : (
                <div className="space-y-3">
                    {shares.map(share => (
                        <article
                            key={share.id}
                            className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <h3 className="break-all font-semibold">
                                    {share.title}
                                </h3>

                                <span className="rounded-full border border-slate-700 px-3 py-1 text-xs">
                                    {share.state}
                                </span>
                            </div>

                            <p className="break-words text-sm text-slate-400">
                                {share.description}
                            </p>

                            <div className="grid gap-3 text-sm sm:grid-cols-4">
                                <div>
                                    <p className="text-xs text-slate-400">
                                        Access
                                    </p>
                                    <p>{share.access_mode}</p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-400">
                                        Artifacts
                                    </p>
                                    <p>{share.artifact_count}</p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-400">
                                        Views
                                    </p>
                                    <p>{share.view_count ?? 0}</p>
                                </div>

                                <div>
                                    <p className="flex items-center gap-1 text-xs text-slate-400">
                                        <Clock size={12} />
                                        Expiration
                                    </p>
                                    <p>
                                        {new Date(
                                            share.expires_at
                                        ).toLocaleString()}
                                    </p>
                                </div>
                            </div>

                            {canManage && (
                                <div className="flex flex-wrap gap-3">
                                    {share.state === "active" && (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => setConfirmation({
                                                id: share.id,
                                                title: share.title,
                                                action: "revoke",
                                            })}
                                            className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50"
                                        >
                                            <Ban size={16} />
                                            Revoke
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setQrShare(share)}
                                        className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50"
                                    >
                                        <QrCode size={16} />
                                        Show QR / Link
                                    </button>

                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => setConfirmation({
                                            id: share.id,
                                            title: share.title,
                                            action: "delete",
                                        })}
                                        className="flex items-center gap-2 rounded-lg border border-red-900 px-3 py-2 text-sm text-red-300 disabled:opacity-50"
                                    >
                                        <Trash2 size={16} />
                                        Delete
                                    </button>
                                </div>
                            )}
                        </article>
                    ))}
                </div>
            )}
            {qrShare && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                    <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6">
                        <div className="flex items-center justify-between">
                            <h3 className="font-semibold">Share: {qrShare.title}</h3>
                            <button
                                type="button"
                                onClick={() => setQrShare(null)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-800"
                                aria-label="Close"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <div className="flex items-center gap-2">
                            <input
                                readOnly
                                className="w-full rounded border border-slate-700 bg-slate-800 px-3 py-2 text-xs"
                                value={
                                    typeof window !== "undefined"
                                        ? window.location.origin + "/d/" + qrShare.public_id
                                        : "/d/" + qrShare.public_id
                                }
                                onFocus={(e) => e.currentTarget.select()}
                            />
                            <button
                                type="button"
                                className="rounded border border-slate-700 px-3 py-2 text-xs"
                                onClick={() => {
                                    const url = window.location.origin + "/d/" + qrShare.public_id;
                                    navigator.clipboard?.writeText(url);
                                }}
                            >
                                Copy
                            </button>
                        </div>
                        {qrDataUrl && (
                            <div className="flex justify-center">
                                <img
                                    src={qrDataUrl}
                                    alt="QR"
                                    className="rounded bg-white p-2"
                                    width={200}
                                    height={200}
                                />
                            </div>
                        )}
                        <div className="text-xs text-slate-400">
                            Views: {qrShare.view_count ?? 0}
                            {qrShare.last_viewed_at && (
                                <> · Last viewed: {new Date(qrShare.last_viewed_at).toLocaleString()}</>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </section>
    );
}