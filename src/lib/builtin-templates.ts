/**
 * Built-in starting-point templates.
 *
 * These are VIRTUAL — they do not exist as custom_templates rows until
 * the user clicks "Use as starting point" (POST /api/templates/clone).
 *
 * Constraint: template-import.ts strips <style> tags and only allows a
 * whitelist of inline style properties (color, background-color, text-align,
 * font-size, font-weight, border-radius, padding, margin). So all styling
 * below is inline style="..." only. No <style> blocks, no gap/flex/grid.
 *
 * The `<!-- DOWNLOAD_UI -->` marker survives sanitization (it's an HTML
 * comment) and is where /d/[id] injects our 5-mode download UI.
 */

export type BuiltinTemplateId =
  | "builtin:default"
  | "builtin:minimal"
  | "builtin:bold";

export interface BuiltinTemplate {
  id: BuiltinTemplateId;
  name: string;
  description: string;
  html: string;
}

export const DOWNLOAD_UI_MARKER = "<!-- DOWNLOAD_UI -->";

const defaultHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Download</title></head>
<body style="margin:0;padding:24px;background-color:#ffffff;font-weight:normal;">
  <main style="padding:40px;border-radius:16px;background-color:#ffffff;margin:0;text-align:center;">
    <h1 style="font-size:24px;color:#111111;text-align:center;margin:0;">Your download is ready</h1>
    <p style="font-size:16px;color:#666666;text-align:center;margin:0;">Choose a build below. Your download will start automatically if enabled.</p>
    <div style="padding:16px;margin:0;">
      ${DOWNLOAD_UI_MARKER}
    </div>
  </main>
</body>
</html>`;

const minimalHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Download</title></head>
<body style="margin:0;padding:24px;font-weight:normal;">
  <main style="padding:0;margin:0;text-align:center;">
    <h1 style="font-size:20px;color:#111111;text-align:center;margin:0;">Download</h1>
    <div style="padding:16px;margin:0;">
      ${DOWNLOAD_UI_MARKER}
    </div>
  </main>
</body>
</html>`;

const boldHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Download</title></head>
<body style="margin:0;padding:32px;background-color:#0b0b0f;font-weight:normal;">
  <main style="padding:24px;margin:0;">
    <h1 style="font-size:40px;font-weight:bold;color:#ffffff;margin:0;">Grab your build.</h1>
    <p style="font-size:16px;color:#a1a1aa;margin:0;">Pick an option. Auto-download fires if your link has it enabled.</p>
    <div style="padding:16px;margin:0;">
      ${DOWNLOAD_UI_MARKER}
    </div>
  </main>
</body>
</html>`;

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  { id: "builtin:default", name: "Default", description: "Centered heading + subtitle, light theme.", html: defaultHtml },
  { id: "builtin:minimal", name: "Minimal", description: "Bare heading, no chrome.", html: minimalHtml },
  { id: "builtin:bold", name: "Bold", description: "Dark, large-type hero.", html: boldHtml },
];

export function getBuiltinTemplate(id: string): BuiltinTemplate | undefined {
  return BUILTIN_TEMPLATES.find((t) => t.id === id);
}

export function isBuiltinTemplateId(id: string): boolean {
  return typeof id === "string" && id.startsWith("builtin:") &&
    BUILTIN_TEMPLATES.some((t) => t.id === id);
}