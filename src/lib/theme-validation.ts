import { z } from "zod";

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const themeConfigSchema = z.object({
    brandName: z.string().trim().min(1).max(80),
    heading: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500),

    backgroundColor: color,
    surfaceColor: color,
    textColor: color,
    primaryColor: color,
    buttonTextColor: color,

    layout: z.enum(["centered","split","compact"]),
    borderRadius: z.number().int().min(0).max(32),

    buttonLabel: z.string().trim().min(1).max(40),
}).strict();

export type ThemeConfig = z.infer<typeof themeConfigSchema>;

export const defaultTheme: ThemeConfig = {
    brandName: "Direct Drop",
    heading: "Your files are ready",
    description: "Review the available files before downloading.",

    backgroundColor: "#020617",
    surfaceColor: "#0F172A",
    textColor: "#F8FAFC",
    primaryColor: "#2563EB",
    buttonTextColor: "#FFFFFF",

    layout: "centered",
    borderRadius: 16,
    buttonLabel: "Download file",
};

export const themeInputSchema = z.object({
    name: z.string().trim().min(1).max(80),
    config: themeConfigSchema,
}).strict();

export function validateTheme(input: unknown): ThemeConfig {
    return themeConfigSchema.parse(input);
}

export function resolveTheme(input: unknown): ThemeConfig {
    const parsed = themeConfigSchema.safeParse(input);

    return parsed.success
        ? parsed.data
        : {...defaultTheme};
}