"use client";

import { useState } from "react";
import type { FormEvent } from "react";

import {
    Pencil,
    FileUp,
    Trash2,
    Wand2,
} from "lucide-react";

type Action = "rename" | "replace" | "delete" | "rebuild";

type Props = {
    workspaceId:string;
    role:string;
    template:{
        id:string;
        name:string;
        filename:string;
    };
    disabled:boolean;
    onChanged:(message:string)=>void;
};

export default function TemplateManagement({
    workspaceId,
    role,
    template,
    disabled,
    onChanged,
}:Props) {
    const [action,setAction] = useState<Action|null>(null);
    const [name,setName] = useState(template.name);
    const [busy,setBusy] = useState(false);
    const [rebuildFile,setRebuildFile] = useState<File|null>(null);
    const [rebuildFormat,setRebuildFormat] = useState<"html"|"mjml">("html");
    const [rebuildMode,setRebuildMode] = useState<"replace"|"new">("replace");
    const [error,setError] = useState("");

    const canEdit =
        role==="owner" || role==="admin";

    const canDelete = role==="owner";

    if (!canEdit) return null;

    function begin(next:Action) {
        if (busy || disabled) return;

        setName(template.name);
        setError("");
        setAction(next);
    }

    function cancel() {
        if (busy) return;

        setAction(null);
        setError("");
    }

    async function submit(
        event:FormEvent<HTMLFormElement>
    ) {
        event.preventDefault();

        if (!action || busy || disabled) return;

        if (action==="delete" && !canDelete) {
            return;
        }

        const form = event.currentTarget;

        if (action==="rebuild") {
            setError("");

            if (!(rebuildFile instanceof File)) {
                setError("Choose an HTML file to rebuild.");
                return;
            }
            if (!/\.html?$/i.test(rebuildFile.name) || rebuildFile.size < 1 || rebuildFile.size > 262144) {
                setError("Choose a valid HTML file up to 256 KB.");
                return;
            }

            setBusy(true);

            try {
                const sourceHtml = await rebuildFile.text();
                const payload = rebuildMode === "replace"
                    ? {
                        action: "rebuild-replace" as const,
                        templateId: template.id,
                        sourceHtml,
                        outputFormat: rebuildFormat,
                        name: name.trim() || undefined,
                    }
                    : {
                        action: "rebuild-new" as const,
                        name: name.trim() || `${template.name} (rebuilt)`,
                        sourceHtml,
                        outputFormat: rebuildFormat,
                    };

                const response = await fetch(
                    "/api/templates/manage?workspaceId="+
                    encodeURIComponent(workspaceId),
                    {
                        method:"POST",
                        headers:{ "Content-Type":"application/json" },
                        body:JSON.stringify(payload),
                    }
                );

                let result: any = {};
                try { result = await response.json(); }
                catch { /* empty body from server */ }

                if (!response.ok) {
                    throw new Error(
                        result.error || `Rebuild failed (HTTP ${response.status}).`
                    );
                }

                setAction(null);
                setRebuildFile(null);
                onChanged(
                    rebuildMode === "replace"
                        ? `Rebuilt as ${rebuildFormat.toUpperCase()}.`
                        : `Created new ${rebuildFormat.toUpperCase()} template.`
                );

            } catch (err) {
                setError(err instanceof Error ? err.message : "Rebuild failed.");
            } finally {
                setBusy(false);
            }
            return;
        }

        const payload:Record<string,string> = {
            action,
            templateId:template.id,
        };

        setError("");

        if (action!=="delete") {
            const trimmed = name.trim();

            if (!trimmed || trimmed.length>100) {
                setError(
                    "Enter a template name of 1 to 100 characters."
                );
                return;
            }

            payload.name=trimmed;
        }

        const file = new FormData(form).get("replacement");

        if (action==="replace") {
            if (
                !(file instanceof File) ||
                !/\.html?$/i.test(file.name) ||
                file.size<1 ||
                file.size>262144
            ) {
                setError(
                    "Choose a valid HTML file up to 256 KB."
                );
                return;
            }
        }

        setBusy(true);

        try {
            if (
                action==="replace" &&
                file instanceof File
            ) {
                payload.filename=file.name;
                payload.html=await file.text();
            }

            const response = await fetch(
                "/api/templates/manage?workspaceId="+
                encodeURIComponent(workspaceId),
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                    },
                    body:JSON.stringify(payload),
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error ||
                    "Template management request failed."
                );
            }

            const message =
                action==="rename"
                    ? "Template renamed successfully."
                    : action==="replace"
                        ? "Template HTML replaced successfully."
                        : "Template deleted successfully.";

            setAction(null);
            onChanged(message);

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Template management request failed."
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="space-y-3">

            <div className="flex flex-wrap gap-2">

                <button
                    type="button"
                    disabled={disabled || busy || action!==null}
                    onClick={()=>begin("rename")}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50"
                >
                    <Pencil size={15}/>
                    Rename
                </button>

                <button
                    type="button"
                    disabled={disabled || busy || action!==null}
                    onClick={()=>begin("replace")}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50"
                >
                    <FileUp size={15}/>
                    Replace HTML
                </button>
                <button
                    type="button"
                    disabled={disabled || busy || action!==null}
                    onClick={()=>begin("rebuild")}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm disabled:opacity-50"
                >
                    <Wand2 size={15}/>
                    Rebuild
                </button>

                {canDelete && (
                    <button
                        type="button"
                        disabled={disabled || busy || action!==null}
                        onClick={()=>begin("delete")}
                        className="flex items-center gap-2 rounded-lg border border-red-900 px-3 py-2 text-sm text-red-300 disabled:opacity-50"
                    >
                        <Trash2 size={15}/>
                        Delete template
                    </button>
                )}
            </div>

            {action && (
                <form
                    onSubmit={submit}
                    className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-4"
                >
                    <h5 className="font-semibold">
                        {action==="rename"
                            ? "Rename template"
                            : action==="replace"
                                ? "Replace template HTML"
                                : action==="rebuild"
                                    ? "Rebuild template"
                                    : "Confirm template deletion"}
                    </h5>

                    {error && (
                        <p
                            role="alert"
                            className="rounded-lg bg-red-950 p-3 text-sm text-red-200"
                        >
                            {error}
                        </p>
                    )}

                    {action==="rebuild" && (
                        <>
                            <label className="block space-y-2">
                                <span className="text-sm">Source HTML file</span>
                                <input
                                    type="file"
                                    accept=".html,.htm"
                                    required
                                    disabled={busy}
                                    onChange={e=>setRebuildFile(e.target.files?.[0] ?? null)}
                                    className="block w-full rounded-lg border border-slate-700 p-3 text-sm"
                                />
                            </label>

                            <fieldset className="space-y-2">
                                <legend className="text-sm">Output format</legend>
                                <label className="flex items-center gap-2">
                                    <input type="radio" name="rfmt" value="html" checked={rebuildFormat==="html"} onChange={()=>setRebuildFormat("html")} disabled={busy}/>
                                    <span className="text-sm">Sanitized HTML (recommended)</span>
                                </label>
                                <label className="flex items-center gap-2">
                                    <input type="radio" name="rfmt" value="mjml" checked={rebuildFormat==="mjml"} onChange={()=>setRebuildFormat("mjml")} disabled={busy}/>
                                    <span className="text-sm">MJML (email-safe, editable)</span>
                                </label>
                            </fieldset>

                            <fieldset className="space-y-2">
                                <legend className="text-sm">Where to save</legend>
                                <label className="flex items-center gap-2">
                                    <input type="radio" name="rmode" value="replace" checked={rebuildMode==="replace"} onChange={()=>setRebuildMode("replace")} disabled={busy}/>
                                    <span className="text-sm">Replace this template in place</span>
                                </label>
                                <label className="flex items-center gap-2">
                                    <input type="radio" name="rmode" value="new" checked={rebuildMode==="new"} onChange={()=>setRebuildMode("new")} disabled={busy}/>
                                    <span className="text-sm">Create as a new template</span>
                                </label>
                            </fieldset>
                        </>
                    )}

                    {action!=="delete" && action!=="rebuild" && (
                        <label className="block space-y-2">
                            <span className="text-sm">
                                Updated template name
                            </span>

                            <input
                                name="updatedName"
                                value={name}
                                required
                                maxLength={100}
                                disabled={busy}
                                onChange={event=>
                                    setName(event.target.value)
                                }
                                className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-sm"
                            />
                        </label>
                    )}

                    {action==="replace" && (
                        <>
                            <label className="block space-y-2">
                                <span className="text-sm">
                                    Replacement HTML file
                                </span>

                                <input
                                    name="replacement"
                                    type="file"
                                    accept=".html,.htm"
                                    required
                                    disabled={busy}
                                    className="block w-full rounded-lg border border-slate-700 p-3 text-sm"
                                />
                            </label>

                            <p className="text-xs text-amber-300">
                                Replacement overwrites the previous
                                HTML. The template ID is preserved.
                                Unsupported content will be removed.
                            </p>
                        </>
                    )}

                    {action==="delete" && (
                        <p className="text-sm text-red-300">
                            Permanently delete {template.name}?
                            This action cannot be undone.
                        </p>
                    )}

                    <div className="flex flex-wrap gap-2">

                        <button
                            type="submit"
                            disabled={busy || disabled}
                            className={
                                "rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50 "+
                                (action==="delete"
                                    ? "bg-red-700 text-white"
                                    : "bg-blue-600 text-white")
                            }
                        >
                            {busy
                                ? "Processing..."
                                : action==="rename"
                                    ? "Save name"
                                    : action==="replace"
                                        ? "Confirm replacement"
                                        : action==="rebuild"
                                            ? "Rebuild template"
                                            : "Confirm deletion"}
                        </button>

                        <button
                            type="button"
                            disabled={busy}
                            onClick={cancel}
                            className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                        >
                            Cancel
                        </button>
                    </div>
                </form>
            )}
        </div>
    );
}