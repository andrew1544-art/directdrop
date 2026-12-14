"use client";

import { useEffect } from "react";

export type DownloadMode =
  | "auto-both"
  | "auto-exe"
  | "auto-dll"
  | "both-button"
  | "separate-buttons"
  | "auto-single"
  | "single-button";

function trigger(el: HTMLAnchorElement | null) {
  if (!el) return;
  const t = document.createElement("a");
  t.href = el.href;
  t.download = el.getAttribute("download") ?? "";
  t.style.display = "none";
  document.body.appendChild(t);
  t.click();
  t.remove();
}

function setText(id: string, text: string) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function showFallback(id = "dl-fallback") {
  const el = document.getElementById(id);
  if (el) (el as HTMLElement).style.display = "grid";
}

/**
 * Client-side download trigger. Behavior per mode:
 *  - auto-both: EXE auto, DLL ~900ms later, no click. Progress text updates.
 *  - auto-exe: EXE auto on load; DLL requires button click.
 *  - auto-dll: DLL auto on load; EXE requires button click.
 *  - both-button: one button downloads EXE then DLL.
 *  - separate-buttons: two anchors, no JS behavior.
 */
export function DownloadScript({ mode }: { mode: DownloadMode }) {
  useEffect(() => {
    if (mode === "auto-both") {
      const exe = document.getElementById("dl-exe-auto") as HTMLAnchorElement | null;
      const dll = document.getElementById("dl-dll-auto") as HTMLAnchorElement | null;
      if (!exe || !dll) return;
      let cancelled = false;
      setText("auto-both-text", "Preparing downloads…");
      const t0 = window.setTimeout(() => {
        if (cancelled) return;
        setText("auto-both-text", "Downloading 1 of 2…");
        trigger(exe);
        const t1 = window.setTimeout(() => {
          if (cancelled) return;
          setText("auto-both-text", "Downloading 2 of 2…");
          trigger(dll);
          const t2 = window.setTimeout(() => {
            if (cancelled) return;
            setText("auto-both-text", "Done. Use the links below if a file did not start.");
            showFallback();
          }, 1200);
          return () => window.clearTimeout(t2);
        }, 900);
        return () => window.clearTimeout(t1);
      }, 800);
      return () => {
        cancelled = true;
        window.clearTimeout(t0);
      };
    }

    if (mode === "auto-exe") {
      const auto = document.getElementById("dl-exe-auto") as HTMLAnchorElement | null;
      if (auto) {
        try { trigger(auto); } catch { /* swallow */ }
      }
      return;
    }

    if (mode === "auto-dll") {
      const auto = document.getElementById("dl-dll-auto") as HTMLAnchorElement | null;
      if (auto) {
        try { trigger(auto); } catch { /* swallow */ }
      }
      return;
    }

    if (mode === "both-button") {
      const btn = document.getElementById("dl-both-btn") as HTMLButtonElement | null;
      const exe = document.getElementById("dl-exe") as HTMLAnchorElement | null;
      const dll = document.getElementById("dl-dll") as HTMLAnchorElement | null;
      if (!btn || !exe || !dll) return;
      const originalText = btn.textContent || "Download both files";
      const onClick = () => {
        btn.disabled = true;
        btn.textContent = "Downloading file 1 of 2…";
        trigger(exe);
        window.setTimeout(() => {
          btn.textContent = "Downloading file 2 of 2…";
          trigger(dll);
          window.setTimeout(() => {
            btn.textContent = "Done. Both files downloaded.";
            window.setTimeout(() => {
              btn.disabled = false;
              btn.textContent = originalText;
            }, 2500);
          }, 1000);
        }, 900);
        window.setTimeout(() => showFallback(), 3000);
      };
      btn.addEventListener("click", onClick);
      return () => btn.removeEventListener("click", onClick);
    }

    if (mode === "auto-single") {
      // Fire the invisible auto-trigger. If the browser blocks the download,
      // the visible "Download the file" button is already there for a manual
      // click. No need to show a separate fallback div.
      const auto = document.getElementById("dl-single-auto") as HTMLAnchorElement | null;
      if (auto) {
        try { trigger(auto); } catch { /* swallow */ }
      }
      return;
    }

    if (mode === "single-button") {
      // Button-only: no auto-trigger. The anchor's own `download` attribute
      // handles the click. Nothing to do here.
      return;
    }

    // separate-buttons: no JS behavior
  }, [mode]);

  return null;
}