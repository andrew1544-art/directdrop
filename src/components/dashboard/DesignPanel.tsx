"use client";

import { useEffect,useState } from "react";
import type { FormEvent } from "react";
import DesignPreview from "./DesignPreview";

type Resource = {
    id:string;
    name?:string;
    filename?:string;
};

type Design = {
    id:string;
    name:string;
    design_type:"theme"|"custom";
    theme_id:string|null;
    template_id:string|null;
    logo_image_id:string|null;
    theme_name:string|null;
    template_name:string|null;
    logo_filename:string|null;
    status:string;
};

type Props = {
    workspaceId:string;
    role:string;
};

const fieldClass =
    "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white";

const buttonClass =
    "rounded-lg border border-slate-700 px-4 py-2 text-sm disabled:opacity-50";

export default function DesignPanel({
    workspaceId,
    role,
}:Props) {
    const canEdit =
        role==="owner" || role==="admin";

    const canDelete = role==="owner";

    const [designs,setDesigns] = useState<Design[]>([]);
    const [themes,setThemes] = useState<Resource[]>([]);
    const [templates,setTemplates] = useState<Resource[]>([]);
    const [images,setImages] = useState<Resource[]>([]);

    const [name,setName] = useState("");
    const [designType,setDesignType] =
        useState<"theme"|"custom">("theme");

    const [themeId,setThemeId] = useState("");
    const [templateId,setTemplateId] = useState("");
    const [logoImageId,setLogoImageId] = useState("");
    const [editingId,setEditingId] =
        useState<string|null>(null);

    const [pendingDelete,setPendingDelete] =
        useState<Design|null>(null);

    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [notice,setNotice] = useState("");
    const [revision,setRevision] = useState(0);

    const [previewDesign,setPreviewDesign] =
        useState<Design|null>(null);

    const query =
        "?workspaceId="+encodeURIComponent(workspaceId);

    const endpoint = "/api/designs"+query;

    useEffect(()=>{
        const controller = new AbortController();
        let active = true;

        async function load() {
            setLoading(true);
            setError("");

            try {
                const paths = [
                    "/api/designs",
                    "/api/themes",
                    "/api/templates",
                    "/api/images",
                ];

                const responses = await Promise.all(
                    paths.map(path=>fetch(
                        path+query,{
                            cache:"no-store",
                            signal:controller.signal,
                        }
                    ))
                );

                if (responses.some(r=>!r.ok)) {
                    throw new Error(
                        "Unable to load design resources."
                    );
                }

                const [
                    designData,
                    themeData,
                    templateData,
                    imageData,
                ] = await Promise.all(
                    responses.map(r=>r.json())
                );

                if (!active) return;

                setDesigns(designData.designs || []);
                setThemes(themeData.themes || []);
                setTemplates(templateData.templates || []);
                setImages(imageData.images || []);

            } catch(error) {
                if (!active) return;

                setError(
                    error instanceof Error
                        ? error.message
                        : "Design loading failed."
                );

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

    function resetForm() {
        setEditingId(null);
        setName("");
        setDesignType("theme");
        setThemeId("");
        setTemplateId("");
        setLogoImageId("");
    }

    function refresh() {
        setPreviewDesign(null);
        setRevision(value=>value+1);
    }

    function editDesign(design:Design) {
        if (!canEdit || busy) return;

        setPendingDelete(null);
        setPreviewDesign(null);
        setEditingId(design.id);
        setName(design.name);
        setDesignType(design.design_type);
        setThemeId(design.theme_id || "");
        setTemplateId(design.template_id || "");
        setLogoImageId(design.logo_image_id || "");
        setError("");
        setNotice("");
    }

    async function save(event:FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!canEdit || busy || loading) return;

        setError("");
        setNotice("");

        if (!name.trim()) {
            setError("Enter a design name.");
            return;
        }

        if (designType==="theme" && !themeId) {
            setError("Select a saved theme.");
            return;
        }

        if (designType==="custom" && !templateId) {
            setError("Select an imported template.");
            return;
        }

        const design = {
            name:name.trim(),
            designType,
            logoImageId:logoImageId || null,
            ...(designType==="theme"
                ? {themeId}
                : {templateId}),
        };

        setBusy(true);

        try {
            const response = await fetch(endpoint,{
                method:editingId ? "PATCH" : "POST",
                headers:{
                    "Content-Type":"application/json",
                },
                body:JSON.stringify(
                    editingId
                        ? {
                            action:"update",
                            designId:editingId,
                            design,
                        }
                        : design
                ),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Design saving failed."
                );
            }

            setNotice(
                editingId
                    ? "Design updated successfully."
                    : "Design created successfully."
            );

            resetForm();
            refresh();

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Design saving failed."
            );

        } finally {
            setBusy(false);
        }
    }

    async function confirmDelete() {
        if (
            !canDelete ||
            !pendingDelete ||
            busy ||
            loading
        ) return;

        setBusy(true);
        setError("");
        setNotice("");

        try {
            const response = await fetch(endpoint,{
                method:"PATCH",
                headers:{
                    "Content-Type":"application/json",
                },
                body:JSON.stringify({
                    action:"delete",
                    designId:pendingDelete.id,
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Design deletion failed."
                );
            }

            if (editingId===pendingDelete.id) {
                resetForm();
            }

            setPendingDelete(null);
            setNotice("Design deleted successfully.");
            refresh();

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Design deletion failed."
            );

        } finally {
            setBusy(false);
        }
    }

    const selectedTheme =
        themes.find(item=>item.id===themeId);

    const selectedTemplate =
        templates.find(item=>item.id===templateId);

    const selectedLogo =
        images.find(item=>item.id===logoImageId);

    return (
        <section className="space-y-6">

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h2 className="text-xl font-semibold">
                        Landing-page designs
                    </h2>

                    <p className="mt-1 text-sm text-slate-400">
                        Combine saved themes, imported templates
                        and private logo assets.
                    </p>
                </div>

                <button
                    type="button"
                    disabled={busy || loading}
                    onClick={refresh}
                    className={buttonClass}
                >
                    Refresh designs
                </button>
            </div>

            {error && (
                <p role="alert"
                   className="rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">
                    {error}
                </p>
            )}

            {notice && (
                <p role="status"
                   className="rounded-lg border border-emerald-900 bg-emerald-950/40 p-3 text-sm text-emerald-300">
                    {notice}
                </p>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
                {[
                    ["Saved themes",themes.length],
                    ["Custom templates",templates.length],
                    ["Available images",images.length],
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

            {canEdit ? (
                <div className="grid gap-5 xl:grid-cols-2">

                    <form
                        onSubmit={save}
                        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                    >
                        <h3 className="font-semibold">
                            {editingId
                                ? "Edit design"
                                : "Create design"}
                        </h3>

                        <div>
                            <label
                                htmlFor="design-name"
                                className="mb-2 block text-sm"
                            >
                                Design name
                            </label>

                            <input
                                id="design-name"
                                value={name}
                                maxLength={100}
                                required
                                disabled={busy || loading}
                                onChange={event=>
                                    setName(event.target.value)
                                }
                                className={fieldClass}
                                placeholder="Product documentation"
                            />
                        </div>

                        <div>
                            <label
                                htmlFor="design-type"
                                className="mb-2 block text-sm"
                            >
                                Design source
                            </label>

                            <select
                                id="design-type"
                                value={designType}
                                disabled={busy || loading}
                                onChange={event=>{
                                    setDesignType(
                                        event.target.value==="custom"
                                            ? "custom"
                                            : "theme"
                                    );
                                    setThemeId("");
                                    setTemplateId("");
                                }}
                                className={fieldClass}
                            >
                                <option value="theme">
                                    Saved theme
                                </option>

                                <option value="custom">
                                    Custom HTML template
                                </option>
                            </select>
                        </div>

                        {designType==="theme" ? (
                            <div>
                                <label
                                    htmlFor="design-theme"
                                    className="mb-2 block text-sm"
                                >
                                    Select theme
                                </label>

                                <select
                                    id="design-theme"
                                    required
                                    value={themeId}
                                    disabled={busy || loading}
                                    onChange={event=>
                                        setThemeId(event.target.value)
                                    }
                                    className={fieldClass}
                                >
                                    <option value="">
                                        Choose a theme
                                    </option>

                                    {themes.map(theme=>(
                                        <option
                                            key={theme.id}
                                            value={theme.id}
                                        >
                                            {theme.name}
                                        </option>
                                    ))}
                                </select>

                                {!loading && themes.length===0 && (
                                    <p className="mt-2 text-xs text-slate-400">
                                        Create a theme in the Themes tab first.
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div>
                                <label
                                    htmlFor="design-template"
                                    className="mb-2 block text-sm"
                                >
                                    Select custom template
                                </label>

                                <select
                                    id="design-template"
                                    required
                                    value={templateId}
                                    disabled={busy || loading}
                                    onChange={event=>
                                        setTemplateId(event.target.value)
                                    }
                                    className={fieldClass}
                                >
                                    <option value="">
                                        Choose a template
                                    </option>

                                    {templates.map(template=>(
                                        <option
                                            key={template.id}
                                            value={template.id}
                                        >
                                            {template.name}
                                        </option>
                                    ))}
                                </select>

                                {!loading && templates.length===0 && (
                                    <p className="mt-2 text-xs text-slate-400">
                                        Import an HTML template first.
                                    </p>
                                )}
                            </div>
                        )}

                        <div>
                            <label
                                htmlFor="design-logo"
                                className="mb-2 block text-sm"
                            >
                                Logo image (optional)
                            </label>

                            <select
                                id="design-logo"
                                value={logoImageId}
                                disabled={busy || loading}
                                onChange={event=>
                                    setLogoImageId(event.target.value)
                                }
                                className={fieldClass}
                            >
                                <option value="">
                                    No logo
                                </option>

                                {images.map(image=>(
                                    <option
                                        key={image.id}
                                        value={image.id}
                                    >
                                        {image.filename}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className="flex flex-wrap gap-3">

                            <button
                                type="submit"
                                disabled={
                                    busy ||
                                    loading ||
                                    !name.trim() ||
                                    (
                                        designType==="theme"
                                            ? !themeId
                                            : !templateId
                                    )
                                }
                                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                            >
                                {busy
                                    ? "Saving..."
                                    : editingId
                                        ? "Save changes"
                                        : "Save design"}
                            </button>

                            {editingId && (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={resetForm}
                                    className={buttonClass}
                                >
                                    Cancel editing
                                </button>
                            )}
                        </div>
                    </form>

                    <section
                        data-testid="design-composition"
                        className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                    >
                        <h3 className="font-semibold">
                            Design composition
                        </h3>

                        <div className="space-y-4 rounded-xl border border-slate-700 bg-slate-950 p-6 text-center">

                            {selectedLogo && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={
                                        "/api/images/preview"+query+
                                        "&imageId="+
                                        encodeURIComponent(selectedLogo.id)
                                    }
                                    alt="Selected design logo"
                                    referrerPolicy="no-referrer"
                                    className="mx-auto max-h-24 max-w-full object-contain"
                                />
                            )}

                            <p className="text-xl font-semibold">
                                {name || "Untitled design"}
                            </p>

                            <p className="text-sm text-slate-400">
                                {designType==="theme"
                                    ? selectedTheme?.name ||
                                      "No theme selected"
                                    : selectedTemplate?.name ||
                                      "No template selected"}
                            </p>

                            <p className="text-xs text-slate-500">
                                {selectedLogo?.filename ||
                                 "No logo assigned"}
                            </p>

                            <span className="inline-block rounded-full border border-slate-700 px-3 py-1 text-xs">
                                Draft
                            </span>
                        </div>

                        <p className="text-xs text-slate-400">
                            Save the design, then select Preview design
                            to view its complete rendered appearance.
                        </p>
                    </section>
                </div>
            ) : (
                <p className="rounded-xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-400">
                    Read-only design access.
                </p>
            )}

            <section className="space-y-3">
                <h3 className="font-semibold">
                    Saved designs
                </h3>

                {loading && (
                    <p className="text-sm text-slate-400">
                        Loading designs...
                    </p>
                )}

                {!loading && designs.length===0 && (
                    <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-400">
                        No landing-page designs saved.
                    </p>
                )}

                <div className="grid gap-4 lg:grid-cols-2">

                    {designs.map(design=>(
                        <article
                            key={design.id}
                            className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5"
                        >
                            <div className="flex items-center justify-between gap-3">

                                <h4 className="break-all font-semibold">
                                    {design.name}
                                </h4>

                                <span className="rounded-full border border-slate-700 px-3 py-1 text-xs">
                                    Draft
                                </span>
                            </div>

                            <p className="text-sm text-slate-400">
                                {design.design_type==="theme"
                                    ? "Theme: "+design.theme_name
                                    : "Template: "+design.template_name}
                            </p>

                            <p className="text-sm text-slate-400">
                                Logo: {
                                    design.logo_filename ||
                                    "Not assigned"
                                }
                            </p>

                            {design.logo_image_id && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                    src={
                                        "/api/images/preview"+query+
                                        "&imageId="+
                                        encodeURIComponent(
                                            design.logo_image_id
                                        )
                                    }
                                    alt={"Logo for "+design.name}
                                    referrerPolicy="no-referrer"
                                    loading="lazy"
                                    className="max-h-16 max-w-full object-contain"
                                />
                            )}

                            <div className="flex flex-wrap gap-3">

                                <button
                                    type="button"
                                    disabled={busy || loading}
                                    onClick={()=>{
                                        setPendingDelete(null);
                                        setPreviewDesign(design);
                                    }}
                                    className={buttonClass}
                                >
                                    Preview design
                                </button>

                                {canEdit && (
                                    <button
                                        type="button"
                                        disabled={busy || loading}
                                        onClick={()=>editDesign(design)}
                                        className={buttonClass}
                                    >
                                        Edit design
                                    </button>
                                )}

                                {canDelete && (
                                    <button
                                        type="button"
                                        disabled={busy || loading}
                                        onClick={()=>{
                                            setPendingDelete(design);
                                            setError("");
                                            setNotice("");
                                        }}
                                        className="rounded-lg border border-red-900 px-4 py-2 text-sm text-red-400 disabled:opacity-50"
                                    >
                                        Delete design
                                    </button>
                                )}
                            </div>
                        </article>
                    ))}
                </div>
            </section>

            {previewDesign && (
                <DesignPreview
                    key={previewDesign.id}
                    workspaceId={workspaceId}
                    design={previewDesign}
                    onClose={()=>setPreviewDesign(null)}
                />
            )}

            {pendingDelete && canDelete && (
                <section
                    role="alertdialog"
                    aria-labelledby="design-delete-title"
                    className="space-y-4 rounded-xl border border-red-900 bg-slate-900 p-5"
                >
                    <h3
                        id="design-delete-title"
                        className="font-semibold text-red-300"
                    >
                        Confirm design deletion
                    </h3>

                    <p className="break-all text-sm">
                        {pendingDelete.name}
                    </p>

                    <p className="text-sm text-slate-400">
                        This deletes the design but preserves
                        its theme, template and image assets.
                    </p>

                    <div className="flex flex-wrap gap-3">

                        <button
                            type="button"
                            disabled={busy || loading}
                            onClick={confirmDelete}
                            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                            Confirm deletion
                        </button>

                        <button
                            type="button"
                            disabled={busy}
                            onClick={()=>setPendingDelete(null)}
                            className={buttonClass}
                        >
                            Cancel
                        </button>

                    </div>
                </section>
            )}

        </section>
    );
}