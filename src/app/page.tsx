import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { companySetupStatus } from "@/lib/company-setup";

async function InstallationEntry() {
    await connection();

    let completed:boolean;

    try {
        const state=await companySetupStatus();
        completed=state.completed;
    } catch {
        return (
            <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
                <section className="max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-8">
                    <p className="text-sm font-semibold text-blue-400">
                        DIRECT DROP
                    </p>
                    <h1 className="mt-4 text-2xl font-bold">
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

    redirect(completed ? "/login" : "/signup");
}

export default function Home() {
    return (
        <Suspense fallback={
            <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
                Checking installation...
            </main>
        }>
            <InstallationEntry />
        </Suspense>
    );
}