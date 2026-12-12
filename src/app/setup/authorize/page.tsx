"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, LoaderCircle } from "lucide-react";

export default function SetupAuthorizationPage() {
    const router = useRouter();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    async function submit(
        event: React.FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (busy) return;

        setBusy(true);
        setError("");

        const form = new FormData(event.currentTarget);

        try {
            const response = await fetch(
                "/api/setup/authorize",
                {
                    method: "POST",
                    credentials: "same-origin",
                    cache: "no-store",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        credential: form.get("credential")
                    })
                }
            );

            const result = await response.json();

            if (response.status === 409) {
                router.replace("/login");
                router.refresh();
                return;
            }

            if (!response.ok || result.authorized !== true) {
                setError(
                    result.error || "Authorization failed."
                );
                return;
            }

            router.replace("/signup");
            router.refresh();

        } catch {
            setError("Authorization unavailable.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
            <section className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-8 shadow-2xl">

                <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-blue-600 p-3">
                        <ShieldCheck className="h-6 w-6" />
                    </div>
                    <div>
                        <p className="text-xl font-bold">
                            Direct Drop
                        </p>
                        <p className="text-xs text-slate-400">
                            Administrator authorization
                        </p>
                    </div>
                </div>

                <h1 className="mt-8 text-2xl font-bold">
                    Authorize installation
                </h1>

                <p className="mt-3 text-sm text-slate-400">
                    Confirm that you are authorized to configure
                    this installation.
                </p>

                <form
                    onSubmit={submit}
                    className="mt-6 space-y-4"
                >
                    <label className="block">
                        <span className="text-sm text-slate-300">
                            Private deployment credential
                        </span>

                        <input
                            name="credential"
                            type="password"
                            autoComplete="off"
                            minLength={32}
                            maxLength={256}
                            required
                            disabled={busy}
                            className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-blue-500"
                        />
                    </label>

                    {error && (
                        <div
                            role="alert"
                            className="rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300"
                        >
                            {error}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={busy}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-semibold hover:bg-blue-500 disabled:opacity-50"
                    >
                        {busy && (
                            <LoaderCircle className="h-5 w-5 animate-spin" />
                        )}

                        {busy
                            ? "Authorizing..."
                            : "Continue to registration"}
                    </button>
                </form>

            </section>
        </main>
    );
}