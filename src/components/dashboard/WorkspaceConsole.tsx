"use client";

import { useState } from "react";
import Link from "next/link";

import {
    Files,
    Link2,
    ShieldCheck,
    Building2,
} from "lucide-react";

import ArtifactPanel from "./ArtifactPanel";
import SharePanel from "./SharePanel";
import PublisherPanel from "./PublisherPanel";
import ThemePanel from "./ThemePanel";
import TemplatePanel from "./TemplatePanel";
import ImagePanel from "./ImagePanel";
import DesignPanel from "./DesignPanel";
import ReviewPanel from "./ReviewPanel";
import { ClipboardCheck } from "lucide-react";
import { LayoutTemplate } from "lucide-react";
import { ImageIcon } from "lucide-react";
import { FileCode } from "lucide-react";
import { Palette } from "lucide-react";

type Workspace = {
    id: string;
    name: string;
    role: string;
};

type Tab = "artifacts" | "shares" | "publishers" | "themes" | "templates" | "images" | "designs" | "review" | "security";

export default function WorkspaceConsole({
    workspaces,
}: {
    workspaces: Workspace[];
}) {
    const [selected,setSelected] = useState(
        workspaces[0]?.id || ""
    );

    const [tab,setTab] = useState<Tab>("artifacts");

    const workspace =
        workspaces.find(item => item.id === selected)
        || workspaces[0];

    if (!workspace) {
        return (
            <p className="rounded-xl border border-slate-800 p-6 text-slate-400">
                No workspace assigned.
            </p>
        );
    }

    const tabs = [
        {
            id: "artifacts" as const,
            label: "Artifacts",
            icon: Files,
        },
        {
            id: "shares" as const,
            label: "Shares",
            icon: Link2,
        },
        {
            id: "publishers" as const,
            label: "Publishers",
            icon: ShieldCheck,
        },
        {
            id: "themes" as const,
            label: "Themes",
            icon: Palette,
        },
        {
            id: "templates" as const,
            label: "Custom Templates",
            icon: FileCode,
        },
        {
            id: "images" as const,
            label: "Images",
            icon: ImageIcon,
        },
        {
            id: "designs" as const,
            label: "Landing Designs",
            icon: LayoutTemplate,
        },
        {
            id: "review" as const,
            label: "Artifact Review",
            icon: ClipboardCheck,
        },
        {
            id: "security" as const,
            label: "Security",
            icon: ShieldCheck,
        },
    ];

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900 p-5">

                <div className="flex items-center gap-3">
                    <Building2 size={24} />

                    <div>
                        <label
                            htmlFor="workspace-selector"
                            className="block text-xs text-slate-400"
                        >
                            Active workspace
                        </label>

                        <select
                            id="workspace-selector"
                            value={workspace.id}
                            onChange={event =>
                                setSelected(event.target.value)
                            }
                            className="mt-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                        >
                            {workspaces.map(item => (
                                <option key={item.id} value={item.id}>
                                    {item.name}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                <span className="rounded-lg border border-slate-700 px-3 py-2 text-sm">
                    Role: {workspace.role}
                </span>

                <Link
                    href="/dashboard/storage"
                    className="rounded-lg border border-slate-700 px-4 py-2 text-sm"
                >
                    Storage settings
                </Link>
            </div>

            <nav
                aria-label="Workspace navigation"
                className="flex flex-wrap gap-2"
            >
                {tabs.map(item => {
                    const Icon = item.icon;

                    return (
                        <button
                            key={item.id}
                            type="button"
                            aria-pressed={tab === item.id}
                            onClick={() => setTab(item.id)}
                            className={
                                "flex items-center gap-2 rounded-lg px-4 py-3 text-sm " +
                                (tab === item.id
                                    ? "bg-blue-600 text-white"
                                    : "border border-slate-800 bg-slate-900 text-slate-400")
                            }
                        >
                            <Icon size={17} />
                            {item.label}
                        </button>
                    );
                })}
            </nav>

            {tab === "artifacts" && (
                <ArtifactPanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "shares" && (
                <SharePanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "publishers" && (
                <PublisherPanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "themes" && (
                <ThemePanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "templates" && (
                <TemplatePanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "review" && (
                <ReviewPanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "designs" && (
                <DesignPanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "images" && (
                <ImagePanel
                    key={workspace.id}
                    workspaceId={workspace.id}
                    role={workspace.role}
                />
            )}

            {tab === "security" && (
                <section className="space-y-5 rounded-xl border border-slate-800 bg-slate-900 p-6">
                    <h2 className="text-xl font-semibold">
                        Distribution security
                    </h2>

                    <p className="text-sm text-slate-400">
                        Verification requirements and implementation status.
                    </p>

                    {[
                        ["Private object storage","Implemented"],
                        ["Malware scanning","Implemented"],
                        ["Scanner database freshness","Implemented"],
                        ["SHA-256 integrity verification","Implemented"],
                        ["Workspace authorization","Implemented"],
                        ["Publisher verification","Optional (self-distribution)"],
                        ["Public distribution","Enabled (self-distribution, clean-scan)"],
                    ].map(([name,status]) => (
                        <div
                            key={name}
                            className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3 text-sm"
                        >
                            <span>{name}</span>
                            <span className="text-slate-400">
                                {status}
                            </span>
                        </div>
                    ))}
                </section>
            )}
        </div>
    );
}