"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";

import {
    Palette,
    Save,
    RefreshCw,
    Plus,
    Eye,
} from "lucide-react";

import {
    defaultTheme,
    themeInputSchema,
    type ThemeConfig,
} from "@/lib/theme-validation";

type SavedTheme = {
    id: string;
    name: string;
    config: ThemeConfig;
    created_at: string;
};

const colors = [
    ["backgroundColor","Background"],
    ["surfaceColor","Surface"],
    ["textColor","Text"],
    ["primaryColor","Primary"],
    ["buttonTextColor","Button text"],
] as const;

const textFields = [
    ["brandName","Brand name",80],
    ["heading","Heading",120],
    ["description","Description",500],
    ["buttonLabel","Button label",40],
] as const;

export default function ThemePanel({
    workspaceId,
    role,
}: {
    workspaceId: string;
    role: string;
}) {
    const [themes,setThemes] = useState<SavedTheme[]>([]);
    const [selected,setSelected] = useState<string | null>(null);
    const [name,setName] = useState("New theme");
    const [config,setConfig] = useState<ThemeConfig>({
        ...defaultTheme,
    });

    const [loading,setLoading] = useState(true);
    const [busy,setBusy] = useState(false);
    const [error,setError] = useState("");
    const [notice,setNotice] = useState("");
    const [revision,setRevision] = useState(0);

    const canEdit = role === "owner" || role === "admin";

    const endpoint =
        "/api/themes?workspaceId=" +
        encodeURIComponent(workspaceId);

    useEffect(() => {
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
                        result.error || "Theme inventory failed."
                    );
                }

                if (active) {
                    setThemes(result.themes);
                }

            } catch (error) {
                if (active && !controller.signal.aborted) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Theme inventory failed."
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void load();

        return () => {
            active = false;
            controller.abort();
        };
    },[endpoint,revision]);

    function update<K extends keyof ThemeConfig>(
        key: K,
        value: ThemeConfig[K]
    ) {
        setConfig(current => ({
            ...current,
            [key]:value,
        }));
    }

    function refresh() {
        setLoading(true);
        setRevision(value => value + 1);
    }

    function createNew() {
        setSelected(null);
        setName("New theme");
        setConfig({...defaultTheme});
        setError("");
        setNotice("");
    }

    function selectTheme(theme: SavedTheme) {
        setSelected(theme.id);
        setName(theme.name);
        setConfig({...theme.config});
        setError("");
        setNotice("");
    }

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!canEdit || busy) return;

        setError("");
        setNotice("");

        const parsed = themeInputSchema.safeParse({
            name,
            config,
        });

        if (!parsed.success) {
            setError("Please check the theme configuration.");
            return;
        }

        setBusy(true);

        try {
            const response = await fetch(endpoint,{
                method:selected ? "PATCH" : "POST",
                headers:{
                    "Content-Type":"application/json",
                },
                body:JSON.stringify(
                    selected
                        ? {
                            themeId:selected,
                            theme:parsed.data,
                        }
                        : parsed.data
                ),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.error || "Theme save failed."
                );
            }

            setSelected(result.theme.id);
            setName(result.theme.name);
            setConfig(result.theme.config);

            setNotice("Theme saved successfully.");

            refresh();

        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Theme save failed."
            );
        } finally {
            setBusy(false);
        }
    }

    const fieldClass =
        "w-full rounded-lg border border-slate-700 " +
        "bg-slate-950 p-3 text-sm disabled:opacity-60";

    return (
        <section className="space-y-6 rounded-2xl border border-slate-800 bg-slate-950 p-6">

            <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                    <h2 className="flex items-center gap-2 text-xl font-semibold">
                        <Palette size={22}/>
                        Theme editor
                    </h2>

                    <p className="mt-1 text-sm text-slate-400">
                        Customize branding, colors and layout.
                    </p>
                </div>

                <div className="flex gap-2">
                    {canEdit && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={createNew}
                            className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm"
                        >
                            <Plus size={16}/>
                            New theme
                        </button>
                    )}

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

            <div className="rounded-xl border border-slate-800 p-4">
                <h3 className="mb-3 font-semibold">
                    Saved themes
                </h3>

                {loading ? (
                    <p className="text-sm text-slate-400">
                        Loading themes...
                    </p>
                ) : themes.length === 0 ? (
                    <p className="text-sm text-slate-400">
                        No themes saved.
                    </p>
                ) : (
                    <div className="flex flex-wrap gap-2">
                        {themes.map(theme => (
                            <button
                                key={theme.id}
                                type="button"
                                disabled={busy}
                                aria-pressed={selected === theme.id}
                                onClick={() => selectTheme(theme)}
                                className={
                                    "rounded-lg border px-4 py-2 text-sm " +
                                    (
                                        selected === theme.id
                                            ? "border-blue-500 bg-blue-950"
                                            : "border-slate-700"
                                    )
                                }
                            >
                                {theme.name}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            <div className="grid gap-6 xl:grid-cols-2">

                <form
                    onSubmit={save}
                    className="space-y-5 rounded-xl border border-slate-800 bg-slate-900 p-5"
                >
                    <h3 className="font-semibold">
                        Theme settings
                    </h3>

                    <fieldset
                        disabled={!canEdit || busy}
                        className="space-y-5"
                    >
                        <label className="block space-y-2">
                            <span className="text-sm">
                                Theme name
                            </span>

                            <input
                                id="theme-name"
                                value={name}
                                onChange={event =>
                                    setName(event.target.value)
                                }
                                required
                                maxLength={80}
                                className={fieldClass}
                            />
                        </label>

                        {textFields.map(([key,label,max]) => (
                            <label
                                key={key}
                                className="block space-y-2"
                            >
                                <span className="text-sm">
                                    {label}
                                </span>

                                {key === "description" ? (
                                    <textarea
                                        id={"theme-"+key}
                                        value={config[key]}
                                        maxLength={max}
                                        rows={3}
                                        onChange={event =>
                                            update(key,event.target.value)
                                        }
                                        className={fieldClass}
                                    />
                                ) : (
                                    <input
                                        id={"theme-"+key}
                                        value={config[key]}
                                        required
                                        maxLength={max}
                                        onChange={event =>
                                            update(key,event.target.value)
                                        }
                                        className={fieldClass}
                                    />
                                )}
                            </label>
                        ))}

                        <div>
                            <h4 className="mb-3 text-sm font-medium">
                                Color palette
                            </h4>

                            <div className="grid grid-cols-2 gap-3">
                                {colors.map(([key,label]) => (
                                    <label
                                        key={key}
                                        className="space-y-2 rounded-lg border border-slate-800 p-3"
                                    >
                                        <span className="block text-xs">
                                            {label}
                                        </span>

                                        <div className="flex items-center gap-2">
                                            <input
                                                id={"theme-"+key}
                                                type="color"
                                                value={config[key]}
                                                onChange={event =>
                                                    update(key,event.target.value)
                                                }
                                                className="h-9 w-10 cursor-pointer"
                                            />

                                            <code className="text-xs">
                                                {config[key]}
                                            </code>
                                        </div>
                                    </label>
                                ))}
                            </div>
                        </div>

                        <label className="block space-y-2">
                            <span className="text-sm">
                                Layout
                            </span>

                            <select
                                id="theme-layout"
                                value={config.layout}
                                onChange={event =>
                                    update(
                                        "layout",
                                        event.target.value as ThemeConfig["layout"]
                                    )
                                }
                                className={fieldClass}
                            >
                                <option value="centered">
                                    Centered
                                </option>

                                <option value="split">
                                    Split
                                </option>

                                <option value="compact">
                                    Compact
                                </option>
                            </select>
                        </label>

                        <label className="block space-y-2">
                            <span className="text-sm">
                                Border radius: {config.borderRadius}px
                            </span>

                            <input
                                id="theme-radius"
                                type="range"
                                min={0}
                                max={32}
                                value={config.borderRadius}
                                onChange={event =>
                                    update(
                                        "borderRadius",
                                        Number(event.target.value)
                                    )
                                }
                                className="w-full"
                            />
                        </label>
                    </fieldset>

                    {canEdit && (
                        <button
                            type="submit"
                            disabled={busy}
                            className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold disabled:opacity-50"
                        >
                            <Save size={16}/>
                            {busy ? "Saving..." : "Save theme"}
                        </button>
                    )}

                    {!canEdit && (
                        <p className="text-sm text-slate-400">
                            Read-only theme access.
                        </p>
                    )}
                </form>

                <div className="space-y-4">
                    <h3 className="flex items-center gap-2 font-semibold">
                        <Eye size={18}/>
                        Live preview
                    </h3>

                    <div
                        data-testid="theme-preview"
                        className="min-h-[420px] overflow-hidden border border-slate-700 p-5"
                        style={{
                            backgroundColor:config.backgroundColor,
                            color:config.textColor,
                            borderRadius:config.borderRadius,
                        }}
                    >
                        <div className="mb-8 flex items-center justify-between gap-3">
                            <span className="break-all font-semibold">
                                {config.brandName}
                            </span>

                            <span className="text-xs opacity-70">
                                Preview only
                            </span>
                        </div>

                        <div
                            className={
                                config.layout === "split"
                                    ? "grid gap-5 sm:grid-cols-2"
                                    : config.layout === "compact"
                                        ? "mx-auto max-w-xs space-y-4"
                                        : "mx-auto max-w-md space-y-6 text-center"
                            }
                        >
                            <div className="space-y-3">
                                <h4 className="break-words text-2xl font-bold">
                                    {config.heading}
                                </h4>

                                <p className="break-words text-sm opacity-80">
                                    {config.description}
                                </p>
                            </div>

                            <div
                                className="space-y-4 p-5"
                                style={{
                                    backgroundColor:config.surfaceColor,
                                    borderRadius:config.borderRadius,
                                }}
                            >
                                <div>
                                    <p className="font-medium">
                                        example-document.txt
                                    </p>

                                    <p className="mt-1 text-xs opacity-70">
                                        Text document · Sample file
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    disabled
                                    className="w-full cursor-default px-4 py-3 text-sm font-semibold"
                                    style={{
                                        backgroundColor:config.primaryColor,
                                        color:config.buttonTextColor,
                                        borderRadius:config.borderRadius,
                                    }}
                                >
                                    {config.buttonLabel}
                                </button>

                                <p className="text-xs opacity-70">
                                    Design preview. No file is downloaded.
                                </p>
                            </div>
                        </div>
                    </div>

                    <p className="text-xs text-slate-400">
                        Changes appear immediately in the preview.
                        Save the theme to retain your settings.
                    </p>
                </div>
            </div>
        </section>
    );
}