"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";

export default function LoginForm() {
    const router = useRouter();
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    async function submit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError("");
        setBusy(true);

        const form = new FormData(event.currentTarget);

        try {
            const result = await signIn("credentials", {
                email: form.get("email"),
                password: form.get("password"),
                redirect: false,
                redirectTo: "/dashboard",
            });

            if (!result?.ok || result.error) {
                setError("Invalid username, email or password.");
                return;
            }

            router.replace("/dashboard");
            router.refresh();
        } catch {
            setError("Unable to sign in. Please try again.");
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
            <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8">
                <div className="text-sm font-semibold text-blue-400">
                    DIRECT DROP
                </div>

                <h1 className="mt-4 text-3xl font-bold">
                    Welcome back
                </h1>

                <p className="mt-2 text-slate-400">
                    Sign in to your software distribution workspace.
                </p>

                <form onSubmit={submit} className="mt-8 space-y-5">
                    <label className="block">
                        <span className="text-sm">Username or email</span>
                        <input
                            name="email"
                            type="text"
                            autoComplete="username"
                            required
                            className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 p-3"
                        />
                    </label>

                    <label className="block">
                        <span className="text-sm">Password</span>
                        <input
                            name="password"
                            type="password"
                            autoComplete="current-password"
                            required
                            className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 p-3"
                        />
                    </label>

                    {error && (
                        <p role="alert" className="text-sm text-red-400">
                            {error}
                        </p>
                    )}

                    <button
                        type="submit"
                        disabled={busy}
                        className="w-full rounded-lg bg-blue-600 p-3 font-semibold disabled:opacity-50"
                    >
                        {busy ? "Signing in..." : "Sign in"}
                    </button>
                </form>

                <p className="mt-6 text-xs text-slate-500">
                    Authorized workspace members only.
                </p>
            </section>
        </main>
    );
}