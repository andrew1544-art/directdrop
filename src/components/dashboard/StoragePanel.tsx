"use client";

import { useEffect, useState } from "react";

type StorageStatus = {
    configured: boolean;
    source: "env" | "db" | "none";
    env_complete: boolean;
    db: {
        endpoint: string | null;
        bucket: string | null;
        region: string | null;
        forcePathStyle: boolean;
        hasAccessKey: boolean;
        hasSecret: boolean;
        updatedAt: string | null;
        updatedByEmail: string | null;
    } | null;
};

type Form = {
    endpoint: string;
    bucket: string;
    region: string;
    accessKeyId: string;
    secretAccessKey: string;
    forcePathStyle: boolean;
};

const EMPTY_FORM: Form = {
    endpoint: "",
    bucket: "",
    region: "auto",
    accessKeyId: "",
    secretAccessKey: "",
    forcePathStyle: false,
};

export default function StoragePanel() {
    const [status, setStatus] = useState<StorageStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [form, setForm] = useState<Form>(EMPTY_FORM);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    async function loadStatus() {
        setLoading(true);
        try {
            const res = await fetch("/api/admin/storage", { cache: "no-store" });
            if (res.ok) {
                const data = await res.json() as StorageStatus;
                setStatus(data);
                if (data.db) {
                    setForm({
                        endpoint: data.db.endpoint ?? "",
                        bucket: data.db.bucket ?? "",
                        region: data.db.region ?? "auto",
                        accessKeyId: "",
                        secretAccessKey: "",
                        forcePathStyle: data.db.forcePathStyle,
                    });
                }
            } else {
                const data = await res.json().catch(() => ({}));
                setError(data?.error || "Failed to load storage status.");
            }
        } catch {
            setError("Failed to load storage status.");
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        void loadStatus();
    }, []);

    async function submit(e: React.FormEvent<HTMLFormElement>) {
        e.preventDefault();
        setErr("");
        setSuccess("");
        if (!form.endpoint || !form.bucket || !form.accessKeyId || !form.secretAccessKey) {
            setError("All four credential fields are required.");
            return;
        }
        setBusy(true);
        try {
            const res = await fetch("/api/admin/storage", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(form),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                setError(data?.error || "Storage probe failed.");
                return;
            }
            setSuccess("Storage connected and saved.");
            setForm(prev => ({ ...prev, accessKeyId: "", secretAccessKey: "" }));
            await loadStatus();
        } catch {
            setError("Could not save storage configuration.");
        } finally {
            setBusy(false);
        }
    }

    function setErr(v: string) {
        setError(v);
    }

    const sourceLabel =
        status?.source === "env" ? "Environment variables"
        : status?.source === "db" ? "Dashboard (saved)"
        : "Not configured";

    const isEnv = status?.source === "env";

    return (
        <div className="space-y-6">
            <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-xl font-semibold">Storage status</h2>
                        <p className="text-sm text-slate-400">
                            Where uploaded EXE/DLL files are stored.
                        </p>
                    </div>
                    <span
                        className={
                            "rounded-full px-3 py-1 text-xs font-medium " +
                            (status?.configured
                                ? "bg-emerald-900 text-emerald-200"
                                : "bg-amber-900 text-amber-200")
                        }
                    >
                        {loading ? "Checking…" : status?.configured ? "Connected" : "Not configured"}
                    </span>
                </div>

                {status && (
                    <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
                        <div>
                            <dt className="text-xs text-slate-400">Source</dt>
                            <dd>{sourceLabel}</dd>
                        </div>
                        {status.db && (
                            <>
                                <div>
                                    <dt className="text-xs text-slate-400">Endpoint</dt>
                                    <dd className="break-all">{status.db.endpoint ?? "—"}</dd>
                                </div>
                                <div>
                                    <dt className="text-xs text-slate-400">Bucket</dt>
                                    <dd>{status.db.bucket ?? "—"}</dd>
                                </div>
                                <div>
                                    <dt className="text-xs text-slate-400">Region</dt>
                                    <dd>{status.db.region ?? "—"}</dd>
                                </div>
                            </>
                        )}
                    </dl>
                )}

                {isEnv && (
                    <p className="mt-4 rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm text-slate-300">
                        Storage is configured from environment variables. To change it, edit{" "}
                        <code className="rounded bg-slate-800 px-1">.env.local</code> (or Vercel env)
                        and restart the process. The form below is disabled because the
                        environment takes precedence.
                    </p>
                )}
            </section>

            {!isEnv && (
                <section className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="text-lg font-semibold">Connect Cloudflare R2 (or any S3-compatible bucket)</h3>
                        <a
                            href="https://dash.cloudflare.com/?to=/:account/r2"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-slate-700 px-3 py-2 text-sm"
                        >
                            Open Cloudflare R2 →
                        </a>
                    </div>

                    <ol className="list-decimal space-y-3 pl-5 text-sm text-slate-300">
                        <li>
                            In Cloudflare, open <strong>R2 Object Storage</strong> and click{" "}
                            <strong>Create bucket</strong>. Name it{" "}
                            <code className="rounded bg-slate-800 px-1">directdrop-artifacts</code>{" "}
                            (or any name you prefer). Leave location on Automatic.
                        </li>
                        <li>
                            Click <strong>Manage R2 API Tokens → Create API Token</strong>. Name it
                            anything (e.g. <code className="rounded bg-slate-800 px-1">directdrop-app</code>).
                            Set <strong>Permissions: Object Read &amp; Write</strong>.
                        </li>
                        <li className="rounded-lg border border-red-900 bg-red-950/40 p-3 text-red-100">
                            <strong>⚠ Important:</strong> under <em>Specify bucket(s)</em>, choose{" "}
                            <strong>Apply to specific buckets only</strong> and select your bucket.
                            Do <strong>not</strong> use &ldquo;All buckets&rdquo; — that token could
                            access every R2 bucket in your Cloudflare account.
                        </li>
                        <li>
                            Cloudflare shows the <strong>Access Key ID</strong>,{" "}
                            <strong>Secret Access Key</strong>, and an <strong>Endpoint</strong>.
                            Copy all three now — the secret is shown only once.
                        </li>
                        <li>
                            Paste them into the form below (plus the bucket name and region{" "}
                            <code className="rounded bg-slate-800 px-1">auto</code>) and click{" "}
                            <strong>Test &amp; Save</strong>. The system performs a real
                            upload/read/delete probe before saving.
                        </li>
                    </ol>

                    <form onSubmit={submit} className="space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                            <label className="space-y-1 text-sm">
                                <span className="text-slate-400">Endpoint</span>
                                <input
                                    type="url"
                                    required
                                    value={form.endpoint}
                                    onChange={e => setForm(f => ({ ...f, endpoint: e.target.value }))}
                                    placeholder="https://<account-id>.r2.cloudflarestorage.com"
                                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-slate-400">Bucket</span>
                                <input
                                    type="text"
                                    required
                                    value={form.bucket}
                                    onChange={e => setForm(f => ({ ...f, bucket: e.target.value }))}
                                    placeholder="directdrop-artifacts"
                                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-slate-400">Region</span>
                                <input
                                    type="text"
                                    value={form.region}
                                    onChange={e => setForm(f => ({ ...f, region: e.target.value }))}
                                    placeholder="auto"
                                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                                />
                            </label>
                            <label className="space-y-1 text-sm">
                                <span className="text-slate-400">Access Key ID</span>
                                <input
                                    type="password"
                                    required
                                    value={form.accessKeyId}
                                    onChange={e => setForm(f => ({ ...f, accessKeyId: e.target.value }))}
                                    autoComplete="off"
                                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                                />
                            </label>
                            <label className="space-y-1 text-sm sm:col-span-2">
                                <span className="text-slate-400">Secret Access Key</span>
                                <input
                                    type="password"
                                    required
                                    value={form.secretAccessKey}
                                    onChange={e => setForm(f => ({ ...f, secretAccessKey: e.target.value }))}
                                    autoComplete="off"
                                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2"
                                />
                            </label>
                        </div>

                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={form.forcePathStyle}
                                onChange={e => setForm(f => ({ ...f, forcePathStyle: e.target.checked }))}
                            />
                            Force path-style URLs (leave off for Cloudflare R2)
                        </label>

                        {error && (
                            <p className="rounded-lg border border-red-900 bg-red-950 p-3 text-sm text-red-200">
                                {error}
                            </p>
                        )}
                        {success && (
                            <p className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-200">
                                {success}
                            </p>
                        )}

                        <div className="flex gap-3">
                            <button
                                type="submit"
                                disabled={busy}
                                className="rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
                            >
                                {busy ? "Testing connection…" : "Test & Save"}
                            </button>
                            <button
                                type="button"
                                onClick={() => { setForm(EMPTY_FORM); setError(""); setSuccess(""); }}
                                disabled={busy}
                                className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                            >
                                Clear form
                            </button>
                        </div>
                    </form>
                </section>
            )}
        </div>
    );
}