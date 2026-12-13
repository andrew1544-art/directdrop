"use client";

import { useEffect } from "react";

export type DownloadMode = "auto-both" | "auto-first" | "buttons";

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

/**
 * Client-side two-file download trigger. Replaces the previous inline
 * <script dangerouslySetInnerHTML> so /d/[id] can ship a strict CSP
 * (script-src 'self', no 'unsafe-inline').
 *
 * Behavior is identical to the prior inline script:
 *  - auto-both: click #dl-btn -> download #dl-exe, then #dl-dll ~900ms later
 *  - auto-first: auto-trigger #dl-exe-auto, reveal #dl-exe-fallback after 1.5s
 *  - buttons: no behavior
 */
export function DownloadScript({ mode }: { mode: DownloadMode }) {
  useEffect(() => {
    if (mode === "auto-both") {
      const btn = document.getElementById("dl-btn") as HTMLButtonElement | null;
      const exe = document.getElementById("dl-exe") as HTMLAnchorElement | null;
      const dll = document.getElementById("dl-dll") as HTMLAnchorElement | null;
      if (!btn || !exe || !dll) return;

      const onClick = () => {
        btn.disabled = true;
        btn.textContent = "Downloading file 1 of 2...";
        trigger(exe);
        window.setTimeout(() => {
          btn.textContent = "Downloading file 2 of 2...";
          trigger(dll);
          window.setTimeout(() => {
            btn.textContent = "Done. Use the links below if a file did not start";
          }, 1000);
        }, 900);
      };
      btn.addEventListener("click", onClick);
      return () => btn.removeEventListener("click", onClick);
    }

    if (mode === "auto-first") {
      const auto = document.getElementById("dl-exe-auto") as HTMLAnchorElement | null;
      const fallback = document.getElementById("dl-exe-fallback");
      if (auto) {
        try {
          trigger(auto);
        } catch {
          /* same swallow as the inline script */
        }
      }
      const t = window.setTimeout(() => {
        if (fallback) (fallback as HTMLElement).style.display = "block";
      }, 1500);
      return () => window.clearTimeout(t);
    }

    // "buttons" mode: no script behavior
  }, [mode]);

  return null;
}