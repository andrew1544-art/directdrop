"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

import {
    Upload,
    RefreshCw,
    ShieldCheck,
    FileText,
    Link2,
    Trash2,
    X,
} from "lucide-react";

type Artifact = {
    id: string;
    filename: string;
    size_bytes: string | number;
    sha256: string;
    scan_status: string;
    signature_status: string;
    distribution_status: string;
    created_at: string;
};

type Pair = {
    id: string;
    workspace_id: string;
    name: string;
    exe_artifact_id: string;
    dll_artifact_id: string;
    exe_filename: string;
    dll_filename: string;
    created_at: string;
};

type Verification = {
    integrity: string;
    detail: string;
    publisherVerification: string;
};

type UploadTab = "single" | "pair";

async function sha256Hex(file: File): Promise<string | undefined> {
  try {
    const buf = await file.arrayBuffer();
    if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
    const hash = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
export default function ArtifactPanel({
    workspaceId,
    role,
}: {
    workspaceId: string;
    role: string;
}) {
    const [artifacts, setArtifacts] = useState<Artifact[]>([]);
    const [pairs, setPairs] = useState<Pair[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [tab, setTab] = useState<UploadTab>("single");

    const [results, setResults] = useState<
        Record<string, Verification>
    >({});

    const canManage =
        role === "owner" || role === "admin";

    const query =
        "?workspaceId=" + encodeURIComponent(workspaceId);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError("");

        try {
            const [aRes, pRes] = await Promise.all([
                fetch("/api/artifacts" + query, { cache: "no-store" }),
                fetch("/api/artifact-pairs" + query, { cache: "no-store" }),
            ]);

            const aJson = await aRes.json();
            if (!aRes.ok) throw new Error(aJson.error || "Inventory request failed.");
            setArtifacts(aJson.artifacts);

            if (pRes.ok) {
                const pJson = await pRes.json();
                if (Array.isArray(pJson.pairs)) setPairs(pJson.pairs);
            }
        } catch (e) {
            setError(e instanceof Error ? e.message : "Inventory request failed.");
        } finally {
            setLoading(false);
        }
    }, [query]);

    const [deleteTarget,setDeleteTarget] = useState<
      | { kind: "artifact"; id: string; name: string }
      | { kind: "pair"; id: string; name: string }
      | null
    >(null);
    const [deleting,setDeleting] = useState(false);

    async function confirmDelete() {
      if (!deleteTarget || deleting) return;
      setDeleting(true);
      setError("");
      try {
        const path = deleteTarget.kind === "artifact"
          ? "/api/artifacts/" + encodeURIComponent(deleteTarget.id)
          : "/api/artifact-pairs/" + encodeURIComponent(deleteTarget.id);
        const res = await fetch(path + "?workspaceId=" + encodeURIComponent(workspaceId), {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
        });
        let body: any = {};
        try { body = await res.json(); } catch { /* empty body */ }
        if (!res.ok) {
          throw new Error(body.error || ("Delete failed (HTTP " + res.status + ")"));
        }
        setNotice(
          deleteTarget.kind === "artifact"
            ? "Artifact deleted." + (body.deletedShares ? " Removed " + body.deletedShares + " share(s)." : "")
            : "Pair deleted." + (body.deletedShares ? " Removed " + body.deletedShares + " share(s)." : "")
        );
        setDeleteTarget(null);
        refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Delete failed.");
      } finally {
        setDeleting(false);
      }
    }

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        async function loadInventory() {
            try {
                const [aRes, pRes] = await Promise.all([
                    fetch("/api/artifacts" + query, {
                        cache: "no-store",
                        signal: controller.signal,
                    }),
                    fetch("/api/artifact-pairs" + query, {
                        cache: "no-store",
                        signal: controller.signal,
                    }),
                ]);

                const aJson = await aRes.json();
                if (!aRes.ok) throw new Error(aJson.error || "Inventory request failed.");
                if (active) {
                    setArtifacts(aJson.artifacts);
                    setError("");
                }

                if (pRes.ok) {
                    const pJson = await pRes.json();
                    if (active && Array.isArray(pJson.pairs)) setPairs(pJson.pairs);
                }
            } catch (e) {
                if (active && !controller.signal.aborted) {
                    setError(e instanceof Error ? e.message : "Inventory request failed.");
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void loadInventory();

        return () => {
            active = false;
            controller.abort();
        };
    }, [query]);

    async function uploadSingle(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canManage || busy) return;

        const form = event.currentTarget;
        const data = new FormData(form);
        const file = data.get("file");

        setError("");
        setNotice("");

        if (!(file instanceof File) || !file.size) {
            setError("Select a file first.");
            return;
        }

        const allowedExtensions = [
            ".exe", ".dll", ".msi", ".msix", ".zip", ".pdf", ".txt",
        ];
        const lowerName = file.name.toLowerCase();
        const ext = lowerName.slice(lowerName.lastIndexOf("."));
        if (!allowedExtensions.includes(ext)) {
            setError("Unsupported file type. Use EXE, DLL, MSI, MSIX, ZIP, PDF, or TXT.");
            return;
        }
        if (file.size > 100 * 1024 * 1024) {
            setError("Select a file smaller than 100 MB.");
            return;
        }

        setBusy(true);
        try {
            const prepareRes = await fetch("/api/artifacts/prepare" + query, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    filename: file.name,
                    size: file.size,
                    contentType: file.type || "application/octet-stream",
                }),
            });
            const prepare = await prepareRes.json();
            if (!prepareRes.ok) throw new Error(prepare.error || "Could not prepare upload.");

            const putRes = await fetch(prepare.uploadUrl, {
                method: "PUT",
                headers: { "Content-Type": prepare.contentType },
                body: file,
            });
            if (!putRes.ok) throw new Error("Direct upload to storage failed.");

            const clientHash = await sha256Hex(file);
            const finalizeRes = await fetch("/api/artifacts/finalize" + query, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    key: prepare.key,
                    filename: prepare.filename,
                    contentType: prepare.contentType,
                    ...(clientHash ? { sha256: clientHash } : {}),
                }),
            });
            const finalize = await finalizeRes.json();
            if (!finalizeRes.ok) throw new Error(finalize.error || "Could not finalize upload.");

            form.reset();
            setNotice(
                "File uploaded. Scan status: " + finalize.artifact.scan_status +
                ". Distribution status: " + finalize.artifact.distribution_status + "."
            );
            await refresh();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Upload failed.");
        } finally {
            setBusy(false);
        }
    }

    async function uploadPair(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canManage || busy) return;

        const form = event.currentTarget;
        const data = new FormData(form);
        const exeFile = data.get("file_exe");
        const dllFile = data.get("file_dll");
        const pairName = data.get("pair_name");

        setError("");
        setNotice("");

        if (!(exeFile instanceof File) || !exeFile.size) {
            setError("Select an EXE file.");
            return;
        }
        if (!(dllFile instanceof File) || !dllFile.size) {
            setError("Select a DLL file.");
            return;
        }
        if (!exeFile.name.toLowerCase().endsWith(".exe")) {
            setError("The loader file must end in .exe.");
            return;
        }
        if (!dllFile.name.toLowerCase().endsWith(".dll")) {
            setError("The payload file must end in .dll.");
            return;
        }
        if (typeof pairName !== "string" || pairName.trim().length === 0 || pairName.length > 120) {
            setError("Pair name is required (1-120 chars).");
            return;
        }
        if (exeFile.size > 100 * 1024 * 1024 || dllFile.size > 100 * 1024 * 1024) {
            setError("Each file must be smaller than 100 MB.");
            return;
        }

        setBusy(true);

        async function uploadOne(file: File): Promise<{ id: string; filename: string; scan_status: string }> {
            const prepRes = await fetch("/api/artifacts/prepare" + query, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    filename: file.name,
                    size: file.size,
                    contentType: file.type || "application/octet-stream",
                }),
            });
            const prep = await prepRes.json();
            if (!prepRes.ok) throw new Error(prep.error || "Could not prepare upload.");

            const putRes = await fetch(prep.uploadUrl, {
                method: "PUT",
                headers: { "Content-Type": prep.contentType },
                body: file,
            });
            if (!putRes.ok) throw new Error("Direct upload to storage failed for " + file.name + ".");

            const hash = await sha256Hex(file);
            const finRes = await fetch("/api/artifacts/finalize" + query, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    key: prep.key,
                    filename: prep.filename,
                    contentType: prep.contentType,
                    ...(hash ? { sha256: hash } : {}),
                }),
            });
            const fin = await finRes.json();
            if (!finRes.ok) throw new Error(fin.error || "Could not finalize " + file.name + ".");
            return { id: fin.artifact.id, filename: fin.artifact.filename, scan_status: fin.artifact.scan_status };
        }

        try {
            const exeArt = await uploadOne(exeFile);
            const dllArt = await uploadOne(dllFile);

            const pairRes = await fetch("/api/artifact-pairs" + query, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    name: pairName,
                    exeArtifactId: exeArt.id,
                    dllArtifactId: dllArt.id,
                }),
            });
            const pairJson = await pairRes.json();
            if (!pairRes.ok) throw new Error(pairJson.error || "Could not create pair.");

            form.reset();
            setNotice(
                "Pair \"" + pairJson.pair.name + "\" uploaded. " +
                "EXE: " + exeArt.filename + " (scan " + exeArt.scan_status + "). " +
                "DLL: " + dllArt.filename + " (scan " + dllArt.scan_status + ")."
            );
            await refresh();
        } catch (e) {
            setError(e instanceof Error ? e.message : "Pair upload failed.");
        } finally {
            setBusy(false);
        }
    }

    async function verify(artifactId: string) {
        if (!canManage || busy) return;
        setBusy(true);
        setError("");
        setNotice("");
        setResults(previous => {
            const next = { ...previous };
            delete next[artifactId];
            return next;
        });
        try {
            const response = await fetch("/api/artifacts/verify" + query, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ artifactId }),
            });
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || "Verification failed.");
            setResults(previous => ({ ...previous, [artifactId]: result }));
        } catch (e) {
            setError(e instanceof Error ? e.message : "Verification failed.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-950 p-6 text-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-semibold">Artifact library</h2>
                    <p className="mt-1 text-sm text-slate-400">
                        Private storage, scanning and verification.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void refresh()}
                    disabled={loading || busy}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm disabled:opacity-50"
                >
                    <RefreshCw size={16} />
                    Refresh
                </button>
            </div>

            {canManage && (
                <div className="space-y-4">
                    <nav
                        aria-label="Upload mode"
                        className="flex flex-wrap gap-2"
                    >
                        <button
                            type="button"
                            aria-pressed={tab === "single"}
                            onClick={() => setTab("single")}
                            className={
                                "flex items-center gap-2 rounded-lg px-4 py-3 text-sm " +
                                (tab === "single"
                                    ? "bg-blue-600 text-white"
                                    : "border border-slate-800 bg-slate-900 text-slate-400")
                            }
                        >
                            <Upload size={17} />
                            Single file
                        </button>
                        <button
                            type="button"
                            aria-pressed={tab === "pair"}
                            onClick={() => setTab("pair")}
                            className={
                                "flex items-center gap-2 rounded-lg px-4 py-3 text-sm " +
                                (tab === "pair"
                                    ? "bg-blue-600 text-white"
                                    : "border border-slate-800 bg-slate-900 text-slate-400")
                            }
                        >
                            <Link2 size={17} />
                            EXE + DLL pair
                        </button>
                    </nav>

                    {tab === "single" && (
                        <form
                            onSubmit={uploadSingle}
                            className="space-y-4 rounded-xl border border-dashed border-slate-700 p-5"
                        >
                            <div className="flex items-center gap-3">
                                <Upload size={22} />
                                <div>
                                    <h3 className="font-medium">Upload artifact</h3>
                                    <p className="text-xs text-slate-400">
                                        EXE, DLL, MSI, MSIX, ZIP, PDF, or TXT. Maximum 100 MB.
                                    </p>
                                </div>
                            </div>
                            <input
                                type="file"
                                name="file"
                                accept=".exe,.dll,.msi,.msix,.zip,.pdf,.txt"
                                required
                                disabled={busy}
                                className="block w-full text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-slate-800 file:px-4 file:py-2 file:text-slate-100"
                            />
                            <button
                                type="submit"
                                disabled={busy}
                                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                            >
                                {busy ? "Processing..." : "Upload and scan"}
                            </button>
                        </form>
                    )}

                    {tab === "pair" && (
                        <form
                            onSubmit={uploadPair}
                            className="space-y-4 rounded-xl border border-dashed border-slate-700 p-5"
                        >
                            <div className="flex items-center gap-3">
                                <Link2 size={22} />
                                <div>
                                    <h3 className="font-medium">Upload pair (sideloader)</h3>
                                    <p className="text-xs text-slate-400">
                                        Upload the EXE loader and the DLL payload together.
                                        Both files upload as one pair â€” if either fails,
                                        neither is kept. Maximum 100 MB each.
                                    </p>
                                </div>
                            </div>

                            <label className="block space-y-1 text-sm">
                                <span className="text-slate-400">Pair name</span>
                                <input
                                    type="text"
                                    name="pair_name"
                                    required
                                    maxLength={120}
                                    disabled={busy}
                                    placeholder="e.g. my-loader"
                                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                                />
                            </label>

                            <label className="block space-y-1 text-sm">
                                <span className="text-slate-400">EXE file (loader)</span>
                                <input
                                    type="file"
                                    name="file_exe"
                                    accept=".exe"
                                    required
                                    disabled={busy}
                                    className="block w-full text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-slate-800 file:px-4 file:py-2 file:text-slate-100"
                                />
                            </label>

                            <label className="block space-y-1 text-sm">
                                <span className="text-slate-400">DLL file (payload)</span>
                                <input
                                    type="file"
                                    name="file_dll"
                                    accept=".dll"
                                    required
                                    disabled={busy}
                                    className="block w-full text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-slate-800 file:px-4 file:py-2 file:text-slate-100"
                                />
                            </label>

                            <button
                                type="submit"
                                disabled={busy}
                                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                            >
                                {busy ? "Processing..." : "Upload pair"}
                            </button>
                        </form>
                    )}
                </div>
            )}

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

            {pairs.length > 0 && (
                <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-300">Pairs</h3>
                    {pairs.map(pair => (
                        <article
                            key={pair.id}
                            className="space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-4"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="font-medium">{pair.name}</p>
                                <div className="flex items-center gap-2">
                                    <p className="text-xs text-slate-400">
                                        {new Date(pair.created_at).toLocaleString()}
                                    </p>
                                    {canManage && (
                                        <button
                                            type="button"
                                            disabled={busy || deleting}
                                            onClick={() => setDeleteTarget({
                                                kind: "pair",
                                                id: pair.id,
                                                name: pair.name,
                                            })}
                                            className="flex items-center gap-1 rounded-lg border border-red-900 px-2 py-1 text-xs text-red-300 disabled:opacity-50"
                                        >
                                            <Trash2 size={14} />
                                            Delete
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="grid gap-2 text-sm sm:grid-cols-2">
                                <p>
                                    <span className="text-xs text-slate-400">EXE: </span>
                                    {pair.exe_filename}
                                </p>
                                <p>
                                    <span className="text-xs text-slate-400">DLL: </span>
                                    {pair.dll_filename}
                                </p>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            {loading ? (
                <p className="text-sm text-slate-400">Loading artifacts...</p>
            ) : artifacts.length === 0 ? (
                <div className="rounded-xl border border-slate-800 p-10 text-center">
                    <FileText className="mx-auto mb-3 text-slate-500" size={32} />
                    <p>No artifacts uploaded yet.</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {artifacts.map(artifact => (
                        <article
                            key={artifact.id}
                            className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="break-all font-medium">{artifact.filename}</p>
                                    <p className="text-xs text-slate-400">
                                        {Number(artifact.size_bytes).toLocaleString()} bytes
                                    </p>
                                </div>
                                {canManage && (
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={busy || deleting}
                                            onClick={() => void verify(artifact.id)}
                                            className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50"
                                        >
                                            <ShieldCheck size={16} />
                                            Verify integrity
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy || deleting}
                                            onClick={() => setDeleteTarget({
                                                kind: "artifact",
                                                id: artifact.id,
                                                name: artifact.filename,
                                            })}
                                            className="flex items-center gap-2 rounded-lg border border-red-900 px-3 py-2 text-sm text-red-300 disabled:opacity-50"
                                        >
                                            <Trash2 size={16} />
                                            Delete
                                        </button>
                                    </div>
                                )}
                            </div>
                            <div className="grid gap-3 text-sm sm:grid-cols-3">
                                <div>
                                    <p className="text-xs text-slate-400">Malware scan</p>
                                    <p>
                                        {artifact.scan_status === "skipped" ? (
                                            <span className="rounded bg-amber-900/40 px-2 py-0.5 text-amber-300 text-xs">
                                                Skipped (demo mode)
                                            </span>
                                        ) : (
                                            artifact.scan_status
                                        )}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs text-slate-400">Signature</p>
                                    <p>
                                        {artifact.signature_status === "unsigned" ? (
                                            <span className="rounded bg-amber-900/40 px-2 py-0.5 text-amber-300 text-xs">
                                                Unsigned (self-distribution)
                                            </span>
                                        ) : artifact.signature_status === "verified" ? (
                                            <span className="rounded bg-emerald-900/40 px-2 py-0.5 text-emerald-300 text-xs">
                                                Verified
                                            </span>
                                        ) : (
                                            artifact.signature_status
                                        )}
                                    </p>
                                </div>
                                <div>
                                    <p className="text-xs text-slate-400">Distribution</p>
                                    <p>{artifact.distribution_status}</p>
                                </div>
                            </div>
                            <details className="text-xs text-slate-400">
                                <summary className="cursor-pointer">SHA-256 fingerprint</summary>
                                <p className="mt-2 break-all font-mono">{artifact.sha256}</p>
                            </details>
                            {results[artifact.id] && (
                                <div className="rounded-lg border border-slate-700 p-3 text-sm">
                                    <p>Integrity: {results[artifact.id].integrity}</p>
                                    <p className="mt-1 text-slate-400">{results[artifact.id].detail}</p>
                                    <p className="mt-1 text-xs text-slate-400">
                                        Publisher verification: not evaluated
                                    </p>
                                </div>
                            )}
                        </article>
                    ))}
                </div>
            )}
        
            {deleteTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
                    <div className="w-full max-w-md space-y-4 rounded-xl border border-red-900 bg-slate-900 p-6">
                        <div className="flex items-center justify-between">
                            <h3 className="font-semibold text-red-300">
                                Delete {deleteTarget.kind}?
                            </h3>
                            <button
                                type="button"
                                onClick={() => !deleting && setDeleteTarget(null)}
                                disabled={deleting}
                                className="rounded p-1 text-slate-400 hover:bg-slate-800 disabled:opacity-50"
                            >
                                <X size={18} />
                            </button>
                        </div>
                        <p className="text-sm text-slate-300 break-all">
                            {deleteTarget.name}
                        </p>
                        <p className="text-xs text-amber-300">This will:</p>
                        <ul className="text-xs text-amber-300 list-disc list-inside space-y-1">
                            {deleteTarget.kind === "artifact" && (
                                <>
                                    <li>Delete the file from storage</li>
                                    <li>Delete any shares that reference it</li>
                                    <li>Delete any pairs that use it</li>
                                </>
                            )}
                            {deleteTarget.kind === "pair" && (
                                <li>Delete any shares created from this pair</li>
                            )}
                            <li>Cannot be undone</li>
                        </ul>
                        <div className="flex gap-2 justify-end">
                            <button
                                type="button"
                                onClick={() => setDeleteTarget(null)}
                                disabled={deleting}
                                className="rounded-lg border border-slate-700 px-4 py-2 text-sm disabled:opacity-50"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={() => void confirmDelete()}
                                disabled={deleting}
                                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                            >
                                {deleting ? "Deleting..." : "Delete"}
                            </button>
                        </div>
                    </div>
                </div>
            )}</section>
    );
}