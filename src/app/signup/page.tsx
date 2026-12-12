import { cookies } from "next/headers";
import {
    SETUP_COOKIE,
    verifySetupSession
} from "@/lib/setup-session";

import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { companySetupStatus } from "@/lib/company-setup";
import SignupForm from "./SignupForm";

async function SignupContent() {
    await connection();

    let completed:boolean;

    try {
        const state=await companySetupStatus();
        completed=state.completed;
    } catch {
        return (
            <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
                <section className="max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8">
                    <h1 className="text-2xl font-bold">
                        Installation unavailable
                    </h1>
                    <p className="mt-3 text-slate-400">
                        The installation database is not ready.
                        Contact your deployment administrator.
                    </p>
                </section>
            </main>
        );
    }

    if (completed) {
        redirect("/login");
    }

    const cookieStore=await cookies();

    if (!verifySetupSession(
        cookieStore.get(SETUP_COOKIE)?.value
    )) {
        redirect("/setup/authorize");
    }

    return <SignupForm />;
}

export default function SignupPage() {
    return (
        <Suspense fallback={
            <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
                Checking company registration...
            </main>
        }>
            <SignupContent />
        </Suspense>
    );
}