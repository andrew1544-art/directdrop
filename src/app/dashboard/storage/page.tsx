import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import Link from "next/link";
import { currentUser } from "@/lib/access";
import StoragePanel from "@/components/dashboard/StoragePanel";

async function StorageContent() {
    await connection();
    const user = await currentUser();
    if (!user) redirect("/login");

    return (
        <main className="min-h-screen bg-slate-950 text-white">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-6 py-5">
                <div>
                    <h1 className="text-xl font-bold">Direct Drop</h1>
                    <p className="text-sm text-slate-400">Instance storage configuration</p>
                </div>
                <Link
                    href="/dashboard"
                    className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                >
                    ← Back to dashboard
                </Link>
            </header>

            <section className="mx-auto max-w-4xl space-y-8 p-6 md:p-8">
                <StoragePanel />
            </section>
        </main>
    );
}

export default function StoragePage() {
    return (
        <Suspense fallback={<p className="p-6 text-slate-400">Loading storage settings…</p>}>
            <StorageContent />
        </Suspense>
    );
}