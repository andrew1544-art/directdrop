"use client";

import { useEffect, useState } from "react";
import {
    Link2,
    RefreshCw,
    Ban,
    Trash2,
    Clock,
} from "lucide-react";

type Share = {
    id: string;
    title: string;
    description: string;
    access_mode: string;
    expires_at: string;
    artifact_count: number;
    state: string;
};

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

                            <div className="grid gap-3 text-sm sm:grid-cols-3">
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
        </section>
    );
}