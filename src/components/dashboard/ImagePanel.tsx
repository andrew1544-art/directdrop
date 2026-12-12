"use client";

import { useEffect,useState } from "react";
import type { FormEvent } from "react";
import { ImageIcon,Upload,RefreshCw } from "lucide-react";

type ImageAsset = {
    id:string;
    filename:string;
    content_type:string;
    width:number;
    height:number;
    size_bytes:number;
    sha256:string;
    created_at:string;
};

type Props = {
    workspaceId:string;
    role:string;
};

function formatBytes(bytes:number) {
    if (bytes<1024) return bytes+" B";
    if (bytes<1048576) return (bytes/1024).toFixed(1)+" KB";
    return (bytes/1048576).toFixed(2)+" MB";
}

export default function ImagePanel({
    workspaceId,
    role,
}:Props) {
    const [images,setImages] = useState<ImageAsset[]>([]);
    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [notice,setNotice] = useState("");
    const [revision,setRevision] = useState(0);
    const [selected,setSelected] = useState<ImageAsset|null>(null);

    const canUpload = role==="owner" || role==="admin";
    const canDelete = role==="owner";

    const [pendingDelete,setPendingDelete] =
        useState<ImageAsset|null>(null);

    const endpoint =
        "/api/images?workspaceId="+
        encodeURIComponent(workspaceId);

    const totalBytes = images.reduce(
        (total,image)=>total+image.size_bytes,0
    );

    function previewUrl(id:string) {
        return "/api/images/preview?workspaceId="+
            encodeURIComponent(workspaceId)+
            "&imageId="+encodeURIComponent(id);
    }

    useEffect(()=>{
        const controller = new AbortController();
        let active = true;

        async function load() {
            setLoading(true);

            try {
                const response = await fetch(endpoint,{
                    cache:"no-store",
                    signal:controller.signal,
                });

                const result = await response.json();

                if (!response.ok) {
                    throw new Error(
                        result.error || "Image inventory failed."
                    );
                }

                if (active) setImages(result.images);

            } catch(error) {
                if (active && !controller.signal.aborted) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Image inventory failed."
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
        setError("");
        setSelected(null);
        setRevision(value=>value+1);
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
            const response = await fetch(
                "/api/images/manage?workspaceId="+
                encodeURIComponent(workspaceId),
                {
                    method:"POST",
                    headers:{
                        "Content-Type":"application/json",
                    },
                    body:JSON.stringify({
                        action:"delete",
                        imageId:pendingDelete.id,
                    }),
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error ||
                    "Image deletion failed."
                );
            }

            setPendingDelete(null);
            setSelected(null);
            setNotice("Image deleted successfully.");
            refresh();

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Image deletion failed."
            );
        } finally {
            setBusy(false);
        }
    }

    async function upload(event:FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!canUpload || busy || loading) return;

        const form = event.currentTarget;
        const file = new FormData(form).get("file");

        setError("");
        setNotice("");

        if (
            !(file instanceof File) ||
            file.size<1 ||
            file.size>2097152 ||
            !/\.(png|jpe?g|webp)$/i.test(file.name)
        ) {
            setError(
                "Choose a PNG, JPEG or WebP image up to 2 MB."
            );
            return;
        }

        const body = new FormData();
        body.append("file",file);

        setBusy(true);

        try {
            const response = await fetch(endpoint,{
                method:"POST",
                body,
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Image upload failed."
                );
            }

            form.reset();
            setNotice("Image uploaded successfully.");
            refresh();

        } catch(error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Image upload failed."
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <section className="space-y-6">

            <header className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="text-xl font-semibold">
                        Image library
                    </h2>
                    <p className="mt-1 text-sm text-slate-400">
                        Manage private logos and design images.
                    </p>
                </div>

                <button
                    type="button"
                    disabled={busy || loading}
                    onClick={refresh}
                    className="flex items-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm disabled:opacity-50"
                >
                    <RefreshCw size={16}/>
                    Refresh images
                </button>
            </header>

            <div className="grid gap-4 sm:grid-cols-3">

                <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                    <p className="text-sm text-slate-400">Images</p>
                    <p className="mt-2 text-2xl font-semibold">
                        {images.length} / 50
                    </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                    <p className="text-sm text-slate-400">Storage used</p>
                    <p className="mt-2 text-2xl font-semibold">
                        {formatBytes(totalBytes)}
                    </p>
                    <p className="text-xs text-slate-400">
                        20 MB workspace limit
                    </p>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
                    <p className="text-sm text-slate-400">Storage access</p>
                    <p className="mt-2 text-2xl font-semibold text-emerald-400">
                        Private
                    </p>
                </div>

            </div>

            {error && (
                <p role="alert" className="rounded-xl border border-red-900 bg-red-950 p-4 text-sm text-red-200">
                    {error}
                </p>
            )}

            {notice && (
                <p role="status" className="rounded-xl border border-emerald-900 bg-emerald-950 p-4 text-sm text-emerald-200">
                    {notice}
                </p>
            )}

            {canUpload ? (
                <form
                    onSubmit={upload}
                    className="space-y-4 rounded-xl border border-slate-800 bg-slate-900 p-5"
                >
                    <h3 className="flex items-center gap-2 font-semibold">
                        <Upload size={18}/>
                        Upload image
                    </h3>

                    <label htmlFor="image-file" className="block text-sm">
                        Select an image file
                    </label>

                    <input
                        id="image-file"
                        name="file"
                        type="file"
                        accept=".png,.jpg,.jpeg,.webp"
                        required
                        disabled={busy}
                        className="block w-full rounded-lg border border-slate-700 p-3 text-sm"
                    />

                    <p className="text-xs text-slate-400">
                        PNG, JPEG or WebP. Maximum 2 MB and
                        2048 by 2048 pixels.
                        Images are normalized to WebP.
                    </p>

                    <button
                        type="submit"
                        disabled={busy || loading}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                    >
                        {busy ? "Uploading..." : "Upload image"}
                    </button>
                </form>
            ) : (
                <p className="rounded-xl border border-slate-800 p-4 text-sm text-slate-400">
                    Read-only image access.
                </p>
            )}

            <section className="space-y-4">

                <h3 className="font-semibold">Saved images</h3>

                {loading && (
                    <p className="text-sm text-slate-400">
                        Loading images...
                    </p>
                )}

                {!loading && !error && images.length===0 && (
                    <div className="rounded-xl border border-dashed border-slate-700 p-10 text-center">
                        <ImageIcon size={36} className="mx-auto mb-3 text-slate-500"/>
                        <p className="text-sm text-slate-400">
                            No images uploaded.
                        </p>
                    </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">

                    {images.map(image=>(
                        <article
                            key={image.id}
                            className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900"
                        >
                            <div className="flex h-40 items-center justify-center bg-slate-950 p-4">

                                {/* Private authenticated image; no external optimizer. */}
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                    src={previewUrl(image.id)}
                                    alt={image.filename}
                                    width={image.width}
                                    height={image.height}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="max-h-full max-w-full object-contain"
                                />

                            </div>

                            <div className="space-y-3 p-4">

                                <h4 className="break-all font-semibold">
                                    {image.filename}
                                </h4>

                                <p className="text-xs text-slate-400">
                                    {image.width} x {image.height}
                                    {" | "}
                                    {formatBytes(image.size_bytes)}
                                </p>

                                <p className="text-xs text-emerald-400">
                                    Private WebP image
                                </p>

                                <button
                                    type="button"
                                    onClick={()=>setSelected(image)}
                                    className="w-full rounded-lg border border-slate-700 px-3 py-2 text-sm"
                                >
                                    Preview image
                                </button>

                                {canDelete && (
                                    <button
                                        type="button"
                                        disabled={busy || loading}
                                        onClick={()=>{
                                            setError("");
                                            setNotice("");
                                            setPendingDelete(image);
                                        }}
                                        className="w-full rounded-lg border border-red-900 px-3 py-2 text-sm text-red-400 disabled:opacity-50"
                                    >
                                        Delete image
                                    </button>
                                )}

                                <details className="text-xs text-slate-400">
                                    <summary>SHA-256 integrity hash</summary>
                                    <p className="mt-2 break-all font-mono">
                                        {image.sha256}
                                    </p>
                                </details>

                            </div>
                        </article>
                    ))}

                </div>
            </section>

            {pendingDelete && canDelete && (
                <section
                    role="alertdialog"
                    aria-labelledby="image-delete-title"
                    className="space-y-4 rounded-xl border border-red-900 bg-slate-900 p-5"
                >
                    <h3
                        id="image-delete-title"
                        className="font-semibold text-red-300"
                    >
                        Confirm image deletion
                    </h3>

                    <p className="break-all text-sm">
                        {pendingDelete.filename}
                    </p>

                    <p className="text-sm text-slate-400">
                        This permanently removes the image
                        from the workspace library.
                    </p>

                    <div className="flex flex-wrap gap-3">

                        <button
                            type="button"
                            disabled={busy || loading}
                            onClick={confirmDelete}
                            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                        >
                            {busy
                                ? "Deleting..."
                                : "Confirm deletion"}
                        </button>

                        <button
                            type="button"
                            disabled={busy}
                            onClick={()=>setPendingDelete(null)}
                            className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                        >
                            Cancel
                        </button>

                    </div>
                </section>
            )}

            {selected && (
                <section
                    data-testid="private-image-preview"
                    className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5"
                >
                    <header className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="font-semibold">
                            Private image preview
                        </h3>

                        <button
                            type="button"
                            onClick={()=>setSelected(null)}
                            className="rounded-lg border border-slate-700 px-3 py-2 text-sm"
                        >
                            Close preview
                        </button>
                    </header>

                    <div className="flex min-h-48 items-center justify-center rounded-lg bg-slate-950 p-6">

                        {/* Private authenticated image; no external optimizer. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                            src={previewUrl(selected.id)}
                            alt={"Preview of "+selected.filename}
                            width={selected.width}
                            height={selected.height}
                            referrerPolicy="no-referrer"
                            className="max-h-96 max-w-full object-contain"
                        />

                    </div>

                    <p className="break-all text-sm">
                        {selected.filename}
                    </p>

                    <p className="text-xs text-slate-400">
                        {selected.width} x {selected.height}
                        {" | "}
                        {formatBytes(selected.size_bytes)}
                    </p>
                </section>
            )}

        </section>
    );
}