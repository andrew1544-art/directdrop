"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
    Building2,
    Download,
    ShieldCheck,
    LoaderCircle
} from "lucide-react";

const fields = [
    {
        name:"companyName",
        label:"Company name",
        type:"text",
        placeholder:"Your company name",
        autoComplete:"organization",
        minLength:2,
        maxLength:100
    },
    {
        name:"username",
        label:"Administrator username",
        type:"text",
        placeholder:"Administrator name",
        autoComplete:"nickname",
        minLength:3,
        maxLength:60
    },
    {
        name:"email",
        label:"Email address",
        type:"email",
        placeholder:"admin@company.com",
        autoComplete:"email",
        minLength:3,
        maxLength:254
    },
    {
        name:"password",
        label:"Password",
        type:"password",
        placeholder:"At least 14 characters",
        autoComplete:"new-password",
        minLength:14,
        maxLength:72
    },
    {
        name:"confirmPassword",
        label:"Confirm password",
        type:"password",
        placeholder:"Repeat your password",
        autoComplete:"new-password",
        minLength:14,
        maxLength:72
    },
    {
        name:"setupKey",
        label:"Installation setup key",
        type:"password",
        placeholder:"Private deployment setup key",
        autoComplete:"off",
        minLength:32,
        maxLength:256
    }
];

export default function SignupForm() {
    const router=useRouter();

    const [busy,setBusy]=useState(false);
    const [error,setError]=useState("");

    async function submit(
        event:React.FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (busy) return;

        setError("");

        const form=new FormData(event.currentTarget);
        const data=Object.fromEntries(form.entries());

        if (data.password!==data.confirmPassword) {
            setError("Passwords do not match.");
            return;
        }

        if (
            new TextEncoder().encode(
                String(data.password)
            ).length>72
        ) {
            setError("Password exceeds 72 UTF-8 bytes.");
            return;
        }

        setBusy(true);

        try {
            const response=await fetch("/api/setup",{
                method:"POST",
                credentials:"same-origin",
                cache:"no-store",
                headers:{
                    "Content-Type":"application/json"
                },
                body:JSON.stringify(data)
            });

            const result=await response.json();

            if (
                response.status===409 &&
                result.error==="Company registration already completed."
            ) {
                router.replace("/login");
                router.refresh();
                return;
            }

            if (!response.ok || result.completed!==true) {
                setError(
                    result.error ||
                    "Unable to create company account."
                );
                return;
            }

            router.replace("/login");
            router.refresh();

        } catch {
            setError(
                "Registration unavailable. Please try again."
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center px-5 py-12">
            <section className="w-full max-w-lg rounded-3xl border border-slate-800 bg-slate-900 p-7 sm:p-9 shadow-2xl">

                <div className="flex items-center gap-3">
                    <div className="rounded-xl bg-blue-600 p-3">
                        <Download className="h-6 w-6" />
                    </div>
                    <div>
                        <p className="font-bold text-xl">
                            Direct Drop
                        </p>
                        <p className="text-xs text-slate-400">
                            Company installation
                        </p>
                    </div>
                </div>

                <div className="mt-8">
                    <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold uppercase tracking-wider">
                        <Building2 className="h-4 w-4" />
                        First-time setup
                    </div>

                    <h1 className="mt-3 text-3xl font-bold">
                        Set up your company
                    </h1>

                    <p className="mt-2 text-sm text-slate-400">
                        Create your administrator account
                        and company workspace.
                    </p>
                </div>

                <form
                    onSubmit={submit}
                    className="mt-7 space-y-4"
                >
                    {fields.map(field=>(
                        <label
                            key={field.name}
                            htmlFor={`signup-${field.name}`}
                            className="block"
                        >
                            <span className="text-sm font-medium text-slate-300">
                                {field.label}
                            </span>

                            <input
                                id={`signup-${field.name}`}
                                name={field.name}
                                type={field.type}
                                placeholder={field.placeholder}
                                autoComplete={field.autoComplete}
                                minLength={field.minLength}
                                maxLength={field.maxLength}
                                disabled={busy}
                                required
                                className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 disabled:opacity-50"
                            />
                        </label>
                    ))}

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
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3.5 font-semibold hover:bg-blue-500 disabled:opacity-50"
                    >
                        {busy && (
                            <LoaderCircle className="h-5 w-5 animate-spin" />
                        )}

                        {busy
                            ? "Creating company..."
                            : "Create company account"
                        }
                    </button>
                </form>

                <div className="mt-6 flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-950 p-4">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-blue-400" />

                    <p className="text-xs leading-relaxed text-slate-400">
                        Company registration is available only
                        during initial installation. After setup,
                        this installation will use the login page.
                        Keep your setup key private.
                    </p>
                </div>

                <p className="mt-5 text-center text-xs text-slate-500">
                    Already registered?{" "}
                    <a
                        href="/login"
                        className="text-blue-400 hover:underline"
                    >
                        Sign in
                    </a>
                </p>

            </section>
        </main>
    );
}