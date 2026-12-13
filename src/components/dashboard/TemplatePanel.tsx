"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import TemplateManagement from "./TemplateManagement";

import {
    FileCode,
    Upload,
    Eye,
    RefreshCw,
} from "lucide-react";

type Template = {
    id:string;
    name:string;
    source:"builtin"|"custom";
    description?:string;
    filename?:string;
    sha256?:string;
    size_bytes?:number;
    sanitized?:boolean;
    status?:string;
    created_at?:string;
};

type Preview = {
    name:string;
    html:string;
    status:string;
};

const MAX_TEMPLATE_BYTES = 262144;

function previewDocument(html:string) {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';">
<style>
body {
    margin:0;
    padding:24px;
    font-family:system-ui,sans-serif;
    overflow-wrap:anywhere;
}
* {
    box-sizing:border-box;
}
table {
    max-width:100%;
}
</style>
</head>
<body>${html}</body>
</html>`;
}

export default function TemplatePanel({
    workspaceId,
    role,
}:{
    workspaceId:string;
    role:string;
}) {
    const [templates,setTemplates] = useState<Template[]>([]);
    const [preview,setPreview] = useState<Preview|null>(null);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [notice,setNotice] = useState("");
    const [revision,setRevision] = useState(0);

    const canImport =
        role==="owner" || role==="admin";

    const query =
        "?workspaceId="+encodeURIComponent(workspaceId);

    const endpoint = "/api/templates"+query;

    useEffect(()=>{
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
                        result.error || "Template inventory failed."
                    );
                }

                if (active) {
                    setTemplates(result.templates);
                }

            } catch(error) {
                if (active && !controller.signal.aborted) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Template inventory failed."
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
    },[endpoint,revision]);

    function refresh() {
        setLoading(true);
        setRevision(value=>value+1);
    }

    async function importFile(
        event:FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (!canImport || busy) return;

        const form = event.currentTarget;
        const data = new FormData(form);

        const name = String(
            data.get("name") || ""
        ).trim();

        const file = data.get("file");

        setError("");
        setNotice("");

        if (
            !name ||
            !(file instanceof File) ||
            !/\.html?$/i.test(file.name) ||
            file.size < 1 ||
            file.size > MAX_TEMPLATE_BYTES
        ) {
            setError(
                "Choose an HTML file up to 256 KB and enter a template name."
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
                    name,
                    filename:file.name,
                    html:await file.text(),
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Template import failed."
                );
            }

            form.reset();

            setNotice(
                result.template.sanitized
                    ? "Template imported. Unsupported content was removed."
                    : "Template imported successfully."
            );

            refresh();

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Template import failed."
            );
        } finally {
            setBusy(false);
        }
    }

    async function cloneBuiltin(builtinId:string) {
        if (!canImport || busy) return;

        setBusy(true);
        setError("");
        setNotice("");

        try {
            const response = await fetch(
                "/api/templates/clone"+query,
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                    },
                    body:JSON.stringify({ templateId:builtinId }),
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Could not clone built-in template."
                );
            }

            setNotice("Built-in template copied — you can now edit it below.");
            refresh();

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Could not clone built-in template."
            );
        } finally {
            setBusy(false);
        }
    }
    async function openPreview(id:string) {
        if (busy) return;

        setBusy(true);
        setError("");
        setPreview(null);

        try {
            const response = await fetch(
                "/api/templates/preview"+
                query+
                "&templateId="+encodeURIComponent(id),
                {cache:"no-store"}
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Preview unavailable."
                );
            }

            setPreview(result.template);

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Preview unavailable."
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-950 p-6">

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="flex items-center gap-2 text-xl font-semibold">
                        <FileCode size={22}/>
                        Custom templates
                    </h2>

                    <p className="mt-1 text-sm text-slate-400">
                        Import and preview your own HTML landing-page design.
                    </p>
                </div>

                <button
                    type="button"
                    disabled={busy || loading}
                    onClick={refresh}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm"
                >
                    <RefreshCw size={16}/>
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

            {canImport ? (
                <form
                    onSubmit={importFile}
                    className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                >
                    <h3 className="font-semibold">
                        Import your landing page
                    </h3>

                    <label className="block space-y-2">
                        <span className="text-sm">
                            Template name
                        </span>

                        <input
                            id="template-name"
                            name="name"
                            required
                            maxLength={100}
                            disabled={busy}
                            placeholder="My landing page"
                            className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm"
                        />
                    </label>

                    <label className="block space-y-2">
                        <span className="text-sm">
                            HTML file
                        </span>

                        <input
                            id="template-file"
                            name="file"
                            type="file"
                            accept=".html,.htm"
                            required
                            disabled={busy}
                            className="block w-full rounded-lg border border-slate-700 p-3 text-sm"
                        />
                    </label>

                    <p className="text-xs text-slate-400">
                        Maximum 256 KB. Supported HTML and inline
                        styling are retained. Scripts, forms and
                        external resources are removed.
                    </p>

                    <button
                        type="submit"
                        disabled={busy}
                        className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold disabled:opacity-50"
                    >
                        <Upload size={16}/>
                        {busy ? "Processing..." : "Import template"}
                    </button>
                </form>
            ) : (
                <p className="text-sm text-slate-400">
                    Read-only template access.
                </p>
            )}

            <div className="space-y-3">
                <h3 className="font-semibold">
                    Saved templates
                </h3>

                {loading ? (
                    <p className="text-sm text-slate-400">
                        Loading templates...
                    </p>
                ) : templates.length===0 ? (
                    <p className="text-sm text-slate-400">
                        No custom templates imported.
                    </p>
                ) : templates.map(template=>template.source==="builtin" ? (
                    <article
                        key={template.id}
                        className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h4 className="break-all font-medium">
                                    {template.name}
                                </h4>
                                {template.description && (
                                    <p className="text-xs text-slate-400">
                                        {template.description}
                                    </p>
                                )}
                            </div>
                            <span className="rounded-full border border-slate-600 px-3 py-1 text-xs text-slate-300">
                                Built-in
                            </span>
                        </div>

                        <button
                            type="button"
                            disabled={busy || loading || !canImport}
                            onClick={()=>void cloneBuiltin(template.id)}
                            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold disabled:opacity-50"
                        >
                            <Upload size={16}/>
                            Use as starting point
                        </button>
                    </article>
                ) : (
                    <article
                        key={template.id}
                        className="space-y-3 rounded-xl border border-slate-800 p-4"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h4 className="break-all font-medium">
                                    {template.name}
                                </h4>

                                <p className="text-xs text-slate-400">
                                    {template.filename}
                                    {" · "}
                                    {template.size_bytes} bytes
                                </p>
                            </div>

                            <span className="rounded-full border border-slate-700 px-3 py-1 text-xs">
                                Draft
                            </span>
                        </div>

                        <p className="text-xs text-slate-400">
                            {template.sanitized
                                ? "Unsupported content removed"
                                : "Supported content retained"}
                        </p>

                        {template.sha256 && (
                            <details className="text-xs text-slate-400">
                                <summary className="cursor-pointer">
                                    Content SHA-256
                                </summary>

                                <code className="mt-2 block break-all">
                                    {template.sha256}
                                </code>
                            </details>
                        )}

                        <button
                            type="button"
                            disabled={busy}
                            onClick={()=>void openPreview(template.id)}
                            className="flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm"
                        >
                            <Eye size={16}/>
                            Preview template
                        </button>

                        <TemplateManagement
                            workspaceId={workspaceId}
                            role={role}
                            template={{
                                id:template.id,
                                name:template.name,
                                filename:template.filename ?? "",
                            }}
                            disabled={busy || loading}
                            onChanged={message=>{
                                setPreview(null);
                                setError("");
                                setNotice(message);
                                refresh();
                            }}
                        />
                    </article>
                ))}
            </div>

            {preview && (
                <div className="space-y-4 rounded-xl border border-slate-800 p-4">

                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-semibold">
                            Isolated template preview
                        </h3>

                        <button
                            type="button"
                            onClick={()=>setPreview(null)}
                            className="rounded-lg border border-slate-700 px-3 py-2 text-sm"
                        >
                            Close preview
                        </button>
                    </div>

                    <p className="text-sm text-slate-400">
                        {preview.name} — draft preview only.
                        No public publishing or file delivery.
                    </p>

                    <iframe
                        title="Imported template preview"
                        data-testid="custom-template-preview"
                        sandbox=""
                        referrerPolicy="no-referrer"
                        srcDoc={previewDocument(preview.html)}
                        className="h-[480px] w-full rounded-lg border border-slate-700 bg-white"
                    />
                </div>
            )}
        </section>
    );
}