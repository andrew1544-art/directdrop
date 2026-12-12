"use client";

import { useEffect,useState } from "react";

type Artifact = {
    id:string;
    filename:string;
    sha256:string;
    publisher:string|null;
    scan_status:string;
    signature_status:string;
    distribution_status:string;
};

type Verification = {
    integrity:string;
    detail:string;
};

export default function ReviewPanel({
    workspaceId,
    role,
}:{
    workspaceId:string;
    role:string;
}) {
    const [artifacts,setArtifacts] =
        useState<Artifact[]>([]);

    const [results,setResults] =
        useState<Record<string,Verification>>({});

    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState<string|null>(null);
    const [error,setError] = useState("");
    const [revision,setRevision] = useState(0);

    const query =
        "?workspaceId="+encodeURIComponent(workspaceId);

    const canVerify =
        role==="owner" || role==="admin";

    useEffect(()=>{
        const controller = new AbortController();
        let active = true;

        async function load() {
            setLoading(true);
            setError("");

            try {
                const response = await fetch(
                    "/api/artifacts"+query,{
                        cache:"no-store",
                        signal:controller.signal,
                    }
                );

                if (!response.ok) {
                    throw new Error(
                        "Unable to load artifact inventory."
                    );
                }

                const result = await response.json();

                if (active) {
                    setArtifacts(result.artifacts || []);
                    setResults({});
                }

            } catch(error) {
                if (active) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Inventory loading failed."
                    );
                }

            } finally {
                if (active) setLoading(false);
            }
        }

        void load();

        return ()=>{
            active=false;
            controller.abort();
        };

    },[query,revision]);

    async function verify(artifactId:string) {
        if (!canVerify || busy || loading) return;

        setBusy(artifactId);
        setError("");

        setResults(previous=>{
            const next = {...previous};
            delete next[artifactId];
            return next;
        });

        try {
            const response = await fetch(
                "/api/artifacts/verify"+query,{
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                    },
                    body:JSON.stringify({artifactId}),
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Verification failed."
                );
            }

            if (
                !["verified","mismatch","unavailable"]
                    .includes(result.integrity)
            ) {
                throw new Error(
                    "Invalid verification response."
                );
            }

            setResults(previous=>({
                ...previous,
                [artifactId]:{
                    integrity:result.integrity,
                    detail:result.detail,
                },
            }));

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Verification failed."
            );

        } finally {
            setBusy(null);
        }
    }

    return (
        <section className="space-y-6">

            <header className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold">
                        Artifact review
                    </h2>

                    <p className="mt-1 text-sm text-slate-400">
                        Inspect integrity, scanning and publisher evidence.
                    </p>
                </div>

                <button
                    type="button"
                    disabled={loading || busy!==null}
                    onClick={()=>setRevision(value=>value+1)}
                    className="rounded-lg border border-slate-700 px-4 py-2 text-sm disabled:opacity-50"
                >
                    Refresh review
                </button>
            </header>

            <div className="grid gap-4 sm:grid-cols-3">
                {[
                    ["Artifacts",artifacts.length],
                    ["Quarantined",artifacts.filter(
                        item=>item.distribution_status==="quarantined"
                    ).length],
                    ["Blocked",artifacts.filter(
                        item=>item.distribution_status==="blocked"
                    ).length],
                ].map(([label,count])=>(
                    <div
                        key={label}
                        className="rounded-xl border border-slate-800 bg-slate-900 p-4"
                    >
                        <p className="text-sm text-slate-400">
                            {label}
                        </p>

                        <p className="mt-2 text-2xl font-semibold">
                            {count}
                        </p>
                    </div>
                ))}
            </div>

            {error && (
                <p role="alert"
                   className="rounded-lg border border-red-900 p-3 text-sm text-red-300">
                    {error}
                </p>
            )}

            {!canVerify && (
                <p className="text-sm text-slate-400">
                    Read-only artifact review.
                </p>
            )}

            {loading && (
                <p>Loading artifact evidence...</p>
            )}

            {!loading && artifacts.length===0 && (
                <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-400">
                    No artifacts available for review.
                </p>
            )}

            {artifacts.map(artifact=>{
                const result = results[artifact.id];

                const checks = [
                    [
                        "Stored file integrity",
                        result?.integrity || "Not evaluated",
                    ],
                    [
                        "Recorded malware scan",
                        artifact.scan_status,
                    ],
                    [
                        "Recorded signature status",
                        artifact.signature_status,
                    ],
                    [
                        "Recorded publisher",
                        artifact.publisher || "Not established",
                    ],
                    [
                        "Independent publisher authorization",
                        "Not evaluated",
                    ],
                    [
                        "Distribution status",
                        artifact.distribution_status,
                    ],
                ];

                return (
                    <article
                        key={artifact.id}
                        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                    >
                        <h3 className="break-all font-semibold">
                            {artifact.filename}
                        </h3>

                        <div className="divide-y divide-slate-800">
                            {checks.map(([label,value])=>(
                                <div
                                    key={label}
                                    className="flex flex-wrap justify-between gap-2 py-3 text-sm"
                                >
                                    <span className="text-slate-400">
                                        {label}
                                    </span>

                                    <span className="break-all font-medium">
                                        {value}
                                    </span>
                                </div>
                            ))}
                        </div>

                        <details>
                            <summary className="cursor-pointer text-sm text-slate-400">
                                SHA-256 integrity hash
                            </summary>

                            <p className="mt-2 break-all font-mono text-xs">
                                {artifact.sha256}
                            </p>
                        </details>

                        {result && (
                            <p role="status"
                               className="text-sm text-slate-300">
                                {result.detail}
                            </p>
                        )}

                        <div className="rounded-lg border border-slate-700 p-3">
                            <p className="text-sm font-semibold">
                                Approval readiness: incomplete
                            </p>

                            <p className="mt-1 text-xs text-slate-400">
                                Independent publisher authorization
                                and current approval evidence are required.
                                Integrity verification does not change
                                distribution status.
                            </p>
                        </div>

                        {canVerify && (
                            <button
                                type="button"
                                disabled={busy!==null || loading}
                                onClick={()=>verify(artifact.id)}
                                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                            >
                                {busy===artifact.id
                                    ? "Verifying..."
                                    : "Verify stored integrity"}
                            </button>
                        )}
                    </article>
                );
            })}
        </section>
    );
}