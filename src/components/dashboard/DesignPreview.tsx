"use client";

import { useEffect,useState } from "react";
import { resolveTheme } from "@/lib/theme-validation";

type Props = {
    workspaceId:string;
    design:{
        id:string;
        name:string;
        design_type:"theme"|"custom";
        theme_id:string|null;
        template_id:string|null;
        logo_image_id:string|null;
    };
    onClose:()=>void;
};

type PreviewContent =
    | {
        kind:"theme";
        config:ReturnType<typeof resolveTheme>;
    }
    | {
        kind:"custom";
        html:string;
    };

function previewDocument(html:string) {
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy"
content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none';">
<style>
* { box-sizing:border-box; }
body {
    margin:0;
    padding:24px;
    font-family:system-ui,sans-serif;
    overflow-wrap:anywhere;
}
</style>
</head>
<body>${html}</body>
</html>`;
}

export default function DesignPreview({
    workspaceId,
    design,
    onClose,
}:Props) {
    const [content,setContent] =
        useState<PreviewContent|null>(null);

    const [loading,setLoading] = useState(true);
    const [error,setError] = useState("");

    const query =
        "?workspaceId="+encodeURIComponent(workspaceId);

    const designType = design.design_type;
    const themeId = design.theme_id;
    const templateId = design.template_id;

    useEffect(()=>{
        const controller = new AbortController();
        let active = true;

        async function load() {
            setLoading(true);
            setError("");
            setContent(null);

            try {
                if (designType==="theme") {
                    const response = await fetch(
                        "/api/themes"+query,{
                            cache:"no-store",
                            signal:controller.signal,
                        }
                    );

                    if (!response.ok) {
                        throw new Error(
                            "Unable to load saved theme."
                        );
                    }

                    const result = await response.json();

                    const theme = result.themes.find(
                        (item:{id:string})=>
                            item.id===themeId
                    );

                    if (!theme) {
                        throw new Error(
                            "Assigned theme is unavailable."
                        );
                    }

                    if (active) {
                        setContent({
                            kind:"theme",
                            config:resolveTheme(theme.config),
                        });
                    }

                } else {
                    if (!templateId) {
                        throw new Error(
                            "No custom template assigned."
                        );
                    }

                    const response = await fetch(
                        "/api/templates/preview"+query+
                        "&templateId="+
                        encodeURIComponent(templateId),
                        {
                            cache:"no-store",
                            signal:controller.signal,
                        }
                    );

                    if (!response.ok) {
                        throw new Error(
                            "Unable to load verified template."
                        );
                    }

                    const result = await response.json();

                    if (
                        typeof result.template?.html!=="string" ||
                        result.template.status!=="draft"
                    ) {
                        throw new Error(
                            "Invalid template preview response."
                        );
                    }

                    if (active) {
                        setContent({
                            kind:"custom",
                            html:result.template.html,
                        });
                    }
                }

            } catch(error) {
                if (!active) return;

                setError(
                    error instanceof Error
                        ? error.message
                        : "Design preview failed."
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

    },[query,designType,themeId,templateId]);

    const logo = design.logo_image_id
        ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
                src={
                    "/api/images/preview"+query+
                    "&imageId="+
                    encodeURIComponent(design.logo_image_id)
                }
                alt="Assigned design logo"
                referrerPolicy="no-referrer"
                className="mx-auto max-h-24 max-w-full object-contain"
            />
        )
        : null;

    return (
        <section
            data-testid="rendered-design-preview"
            className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-5"
        >
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="font-semibold">
                        Rendered design preview
                    </h3>

                    <p className="mt-1 text-sm text-slate-400">
                        {design.name}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                >
                    Close preview
                </button>
            </div>

            <p className="rounded-lg border border-slate-700 p-3 text-xs text-slate-400">
                Private draft preview. No files are delivered
                and no download actions are enabled.
            </p>

            {loading && (
                <p role="status">
                    Loading rendered design...
                </p>
            )}

            {error && (
                <p role="alert"
                   className="rounded-lg border border-red-900 p-3 text-sm text-red-300">
                    {error}
                </p>
            )}

            {content?.kind==="theme" && (
                <div
                    data-testid="rendered-theme"
                    style={{
                        backgroundColor:
                            content.config.backgroundColor,
                        color:content.config.textColor,
                        borderRadius:
                            content.config.borderRadius,
                    }}
                    className={
                        content.config.layout==="compact"
                            ? "p-4"
                            : "p-8"
                    }
                >
                    <header className="mb-6 space-y-3 text-center">
                        {logo}

                        <p className="text-sm font-semibold">
                            {content.config.brandName}
                        </p>
                    </header>

                    <div
                        style={{
                            backgroundColor:
                                content.config.surfaceColor,
                            borderRadius:
                                content.config.borderRadius,
                        }}
                        className={
                            content.config.layout==="split"
                                ? "grid gap-6 p-6 md:grid-cols-2"
                                : "space-y-6 p-6 text-center"
                        }
                    >
                        <div className="space-y-3">
                            <h2 className="text-2xl font-semibold">
                                {content.config.heading}
                            </h2>

                            <p className="text-sm">
                                {content.config.description}
                            </p>
                        </div>

                        <div className="space-y-3">
                            <div className="rounded-lg border border-current/20 p-4">
                                <p className="font-medium">
                                    Example document
                                </p>

                                <p className="mt-1 text-xs">
                                    example-document.txt
                                </p>
                            </div>

                            <button
                                type="button"
                                disabled
                                style={{
                                    backgroundColor:
                                        content.config.primaryColor,
                                    color:
                                        content.config.buttonTextColor,
                                    borderRadius:
                                        content.config.borderRadius,
                                }}
                                className="w-full cursor-not-allowed px-4 py-3 text-sm font-semibold opacity-70"
                            >
                                {content.config.buttonLabel}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {content?.kind==="custom" && (
                <div className="overflow-hidden rounded-xl border border-slate-700 bg-white">

                    {logo && (
                        <div className="border-b border-slate-200 p-4">
                            {logo}
                        </div>
                    )}

                    <iframe
                        title="Rendered custom design"
                        data-testid="rendered-custom-design"
                        sandbox=""
                        referrerPolicy="no-referrer"
                        srcDoc={previewDocument(content.html)}
                        className="h-[480px] w-full border-0 bg-white"
                    />

                    <div className="space-y-3 border-t border-slate-200 p-5 text-slate-900">
                        <p className="text-sm font-semibold">
                            Example document
                        </p>

                        <p className="text-xs text-slate-500">
                            example-document.txt
                        </p>

                        <button
                            type="button"
                            disabled
                            className="w-full cursor-not-allowed rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white opacity-60"
                        >
                            Download file
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
}