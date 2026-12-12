import { describe, expect, it } from "vitest";

import {
    defaultTheme,
    themeConfigSchema,
    themeInputSchema,
    validateTheme,
    resolveTheme,
} from "./theme-validation";

describe("theme configuration", () => {

    it("accepts the default theme", () => {
        expect(validateTheme(defaultTheme))
            .toEqual(defaultTheme);
    });

    it("accepts customized branding", () => {
        expect(validateTheme({
            ...defaultTheme,
            brandName:"Example Software",
        }).brandName).toBe("Example Software");
    });

    it("accepts valid custom colors", () => {
        expect(validateTheme({
            ...defaultTheme,
            primaryColor:"#FF6600",
        }).primaryColor).toBe("#FF6600");
    });

    it("rejects invalid colors", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            primaryColor:"invalid",
        }).success).toBe(false);
    });

    it("rejects CSS injection", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            backgroundColor:"url(https://example.invalid)",
        }).success).toBe(false);
    });

    it("rejects unknown layout values", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            layout:"custom-script",
        }).success).toBe(false);
    });

    it("accepts supported layouts", () => {
        for (const layout of [
            "centered","split","compact"
        ]) {
            expect(themeConfigSchema.safeParse({
                ...defaultTheme,
                layout,
            }).success).toBe(true);
        }
    });

    it("rejects negative border radius", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            borderRadius:-1,
        }).success).toBe(false);
    });

    it("rejects excessive border radius", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            borderRadius:100,
        }).success).toBe(false);
    });

    it("rejects oversized headings", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            heading:"a".repeat(121),
        }).success).toBe(false);
    });

    it("rejects empty brand names", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            brandName:" ",
        }).success).toBe(false);
    });

    it("rejects unknown configuration fields", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            customScript:"alert(1)",
        }).success).toBe(false);
    });

    it("rejects automatic download configuration", () => {
        expect(themeConfigSchema.safeParse({
            ...defaultTheme,
            autoDownload:true,
        }).success).toBe(false);
    });

    it("rejects missing configuration fields", () => {
        expect(themeConfigSchema.safeParse({
            brandName:"Incomplete",
        }).success).toBe(false);
    });

    it("falls back to defaults for invalid stored themes", () => {
        expect(resolveTheme({invalid:true}))
            .toEqual(defaultTheme);
    });

    it("returns an independent fallback object", () => {
        const result = resolveTheme(null);

        expect(result).toEqual(defaultTheme);
        expect(result).not.toBe(defaultTheme);
    });

    it("validates theme creation input", () => {
        expect(themeInputSchema.safeParse({
            name:"Business theme",
            config:defaultTheme,
        }).success).toBe(true);
    });

    it("rejects unexpected workspace overrides", () => {
        expect(themeInputSchema.safeParse({
            name:"Business theme",
            config:defaultTheme,
            workspaceId:"override",
        }).success).toBe(false);
    });
});