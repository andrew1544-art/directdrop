"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import {
    RefreshCw,
    ShieldCheck,
    Ban,
    KeyRound,
} from "lucide-react";

type Publisher = {
    id: string;
    publisher_name: string;
    fingerprint: string;
    algorithm: string;
    status: string;
    created_at: string;
    authorized_at: string | null;
    revoked_at: string | null;
};

export default function PublisherPanel({
    workspaceId,
    role,
}: {
    workspaceId: string;
    role: string;
}) {
    const [publishers,setPublishers] = useState<Publisher[]>([]);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [notice,setNotice] = useState("");
    const [revision,setRevision] = useState(0);
    const [confirmation,setConfirmation] =
        useState<Publisher | null>(null);

    const canRegister =
        role === "owner" || role === "admin";

    const canRevoke = role === "owner";

    const endpoint =
        "/api/publishers?workspaceId=" +
        encodeURIComponent(workspaceId);

    useEffect(() => {
        const controller = new AbortController();
        let active = true;

        async function load() {
            try {
                const response = await fetch(endpoint,{
                    cache:"no-store",
                    signal:controller.signal,
                });

                const result = await response.json();

                if (!response.ok) {
                    throw new Error(
                        result.error ||
                        "Publisher inventory failed."
                    );
                }

                if (active) {
                    setPublishers(result.publishers);
                    setError("");
                }
            } catch (error) {
                if (active && !controller.signal.aborted) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Publisher inventory failed."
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
    },[endpoint,revision]);

    function refresh() {
        setLoading(true);
        setRevision(value => value + 1);
    }

    async function register(
        event: FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (!canRegister || busy) return;

        const form = event.currentTarget;
        const data = new FormData(form);

        setError("");
        setNotice("");

        const publisherName =
            String(data.get("publisherName") || "").trim();

        const publicKeyPem =
            String(data.get("publicKeyPem") || "").trim();

        if (
            !publisherName ||
            !publicKeyPem ||
            publicKeyPem.includes("PRIVATE KEY")
        ) {
            setError(
                "Provide a publisher name and public key only."
            );
            return;
        }

        setBusy(true);

        try {
            const response = await fetch(endpoint,{
                method:"POST",
                headers:{
                    "Content-Type":"application/json",
                },
                body:JSON.stringify({
                    publisherName,
                    publicKeyPem,
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error ||
                    "Publisher registration failed."
                );
            }

            form.reset();

            setNotice(
                "Publisher registered. Independent authorization is pending."
            );

            refresh();

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Publisher registration failed."
            );
        } finally {
            setBusy(false);
        }
    }

    async function revoke() {
        if (!confirmation || !canRevoke || busy) return;

        setBusy(true);
        setError("");
        setNotice("");

        try {
            const response = await fetch(endpoint,{
                method:"PATCH",
                headers:{
                    "Content-Type":"application/json",
                },
                body:JSON.stringify({
                    publisherId:confirmation.id,
                    action:"revoke",
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error ||
                    "Publisher revocation failed."
                );
            }

            setConfirmation(null);
            setNotice("Publisher key revoked.");
            refresh();

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Publisher revocation failed."
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-950 p-6">

            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-semibold">
                        Publisher registry
                    </h2>

                    <p className="mt-1 text-sm text-slate-400">
                        Manage publisher public keys and trust records.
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

            {canRegister && (
                <form
                    onSubmit={register}
                    className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                >
                    <h3 className="flex items-center gap-2 font-semibold">
                        <KeyRound size={18} />
                        Register publisher
                    </h3>

                    <div>
                        <label
                            htmlFor="publisher-name"
                            className="mb-2 block text-sm"
                        >
                            Publisher name
                        </label>

                        <input
                            id="publisher-name"
                            name="publisherName"
                            required
                            maxLength={160}
                            disabled={busy}
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm"
                        />
                    </div>

                    <div>
                        <label
                            htmlFor="publisher-public-key"
                            className="mb-2 block text-sm"
                        >
                            Ed25519 public key
                        </label>

                        <textarea
                            id="publisher-public-key"
                            name="publicKeyPem"
                            required
                            maxLength={8192}
                            rows={5}
                            disabled={busy}
                            placeholder="-----BEGIN PUBLIC KEY-----"
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 font-mono text-xs"
                        />
                    </div>

                    <p className="text-xs text-slate-400">
                        Never submit private keys. Registration does
                        not establish publisher identity or authorize
                        software distribution.
                    </p>

                    <button
                        type="submit"
                        disabled={busy}
                        className="rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold disabled:opacity-50"
                    >
                        {busy ? "Processing..." : "Register publisher"}
                    </button>
                </form>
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

            {confirmation && (
                <div className="space-y-4 rounded-xl border border-red-900 bg-slate-900 p-5">
                    <h3 className="font-semibold">
                        Confirm publisher revocation
                    </h3>

                    <p className="text-sm text-slate-400">
                        Revoke the registered key for{" "}
                        {confirmation.publisher_name}?
                    </p>

                    <div className="flex gap-3">
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => void revoke()}
                            className="rounded-lg bg-red-700 px-4 py-2 text-sm disabled:opacity-50"
                        >
                            Confirm revocation
                        </button>

                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmation(null)}
                            className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {loading ? (
                <p className="text-sm text-slate-400">
                    Loading publishers...
                </p>
            ) : publishers.length === 0 ? (
                <div className="rounded-xl border border-slate-800 p-10 text-center">
                    <ShieldCheck
                        size={32}
                        className="mx-auto mb-3 text-slate-500"
                    />

                    <p>No publishers registered.</p>
                </div>
            ) : (
                <div className="space-y-3">
                    {publishers.map(publisher => (
                        <article
                            key={publisher.id}
                            className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                        >
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <h3 className="break-all font-semibold">
                                    {publisher.publisher_name}
                                </h3>

                                <span className="rounded-full border border-slate-700 px-3 py-1 text-xs">
                                    {publisher.status}
                                </span>
                            </div>

                            <div>
                                <p className="text-xs text-slate-400">
                                    Algorithm
                                </p>
                                <p className="text-sm">
                                    {publisher.algorithm}
                                </p>
                            </div>

                            <div>
                                <p className="text-xs text-slate-400">
                                    SHA-256 public key fingerprint
                                </p>

                                <code className="break-all text-xs">
                                    {publisher.fingerprint}
                                </code>
                            </div>

                            {canRevoke &&
                                publisher.status !== "revoked" && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                        setConfirmation(publisher)
                                    }
                                    className="flex items-center gap-2 rounded-lg border border-red-900 px-3 py-2 text-sm text-red-300 disabled:opacity-50"
                                >
                                    <Ban size={16} />
                                    Revoke publisher
                                </button>
                            )}
                        </article>
                    ))}
                </div>
            )}
        </section>
    );
}