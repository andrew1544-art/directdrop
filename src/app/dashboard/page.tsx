import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentUser, listWorkspaces } from "@/lib/access";
import { signOut } from "@/auth";
import WorkspaceConsole from "@/components/dashboard/WorkspaceConsole";

async function DashboardContent() {
    await connection();
    const user = await currentUser();

    if (!user) redirect("/login");

    const workspaces = await listWorkspaces(user.id);

    return (
        <main className="min-h-screen bg-slate-950 text-white">
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-6 py-5">
                <div>
                    <h1 className="text-xl font-bold">
                        Direct Drop
                    </h1>
                    <p className="text-sm text-slate-400">
                        Software distribution management
                    </p>
                </div>

                <form action={async () => {
                    "use server";
                    await signOut({ redirectTo: "/login" });
                }}>
                    <button className="rounded-lg border border-slate-700 px-4 py-2">
                        Sign out
                    </button>
                </form>
            </header>

            <section className="mx-auto max-w-6xl space-y-8 p-6 md:p-8">
                <div>
                    <h2 className="text-3xl font-bold">
                        Welcome, {user.display_name}
                    </h2>

                    <p className="mt-2 text-sm text-slate-400">
                        Manage your distribution workspaces.
                    </p>
                </div>

                <WorkspaceConsole
                    workspaces={workspaces.map(workspace => ({
                        id: workspace.id,
                        name: workspace.name,
                        role: workspace.role,
                    }))}
                />
            </section>
        </main>
    );
}

export default function DashboardPage() {
    return (
        <Suspense fallback={<p>Loading workspace...</p>}>
            <DashboardContent />
        </Suspense>
    );
}