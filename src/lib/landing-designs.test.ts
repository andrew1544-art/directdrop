import { describe,expect,it } from "vitest";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

import { db } from "./db";
import { createImageAsset } from "./image-assets";
import { deleteImageAsset } from "./image-management";
import { createTemplate } from "./templates";
import { manageTemplate } from "./template-management";

import {
    designInputSchema,
    designManagementSchema,
    listLandingDesigns,
    saveLandingDesign,
    deleteLandingDesign,
} from "./landing-designs";

describe("landing design management",()=>{

    it("rejects missing theme references",()=>{
        expect(designInputSchema.safeParse({
            name:"Sample",
            designType:"theme",
        }).success).toBe(false);
    });

    it("rejects conflicting template references",()=>{
        expect(designInputSchema.safeParse({
            name:"Sample",
            designType:"theme",
            themeId:randomUUID(),
            templateId:randomUUID(),
        }).success).toBe(false);
    });

    it("rejects client-controlled publication",()=>{
        expect(designInputSchema.safeParse({
            name:"Sample",
            designType:"theme",
            themeId:randomUUID(),
            status:"published",
        }).success).toBe(false);
    });

    it("rejects unsupported management actions",()=>{
        expect(designManagementSchema.safeParse({
            action:"publish",
            designId:randomUUID(),
        }).success).toBe(false);
    });

    it("rejects invalid references",async()=>{
        await expect(listLandingDesigns(
            randomUUID(),"invalid"
        )).rejects.toMatchObject({status:400});
    });

    it("rejects unauthorized design creation",async()=>{
        await expect(saveLandingDesign(
            randomUUID(),
            randomUUID(),
            {
                name:"Sample",
                designType:"theme",
                themeId:randomUUID(),
            }
        )).rejects.toMatchObject({status:403});
    });

    it("enforces the persistent design lifecycle",async()=>{
        const owner = randomUUID();
        const admin = randomUUID();
        const member = randomUUID();

        const workspace = randomUUID();
        const otherWorkspace = randomUUID();

        const theme = randomUUID();
        const otherTheme = randomUUID();

        try {
            for (const id of [owner,admin,member]) {
                await db.query(
                    `INSERT INTO users(
                        id,email,password_hash,display_name
                     )
                     VALUES(
                        $1,$2,'test-only','Design Management'
                     )`,
                    [id,id+"@example.invalid"]
                );
            }

            for (const id of [
                workspace,otherWorkspace
            ]) {
                await db.query(
                    `INSERT INTO workspaces(id,name,slug)
                     VALUES($1,'Design Management',$2)`,
                    [id,id]
                );
            }

            for (const [id,role] of [
                [owner,"owner"],
                [admin,"admin"],
                [member,"member"],
            ]) {
                await db.query(
                    `INSERT INTO workspace_members(
                        workspace_id,user_id,role
                     )
                     VALUES($1,$2,$3)`,
                    [workspace,id,role]
                );
            }

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 )
                 VALUES($1,$2,'owner')`,
                [otherWorkspace,owner]
            );

            for (const [id,ws] of [
                [theme,workspace],
                [otherTheme,otherWorkspace],
            ]) {
                await db.query(
                    `INSERT INTO themes(
                        id,workspace_id,name,config
                     )
                     VALUES($1,$2,'Test Theme','{}')`,
                    [id,ws]
                );
            }

            const sample = await sharp({
                create:{
                    width:120,
                    height:80,
                    channels:3,
                    background:"#2563EB",
                },
            }).png().toBuffer();

            const logo = await createImageAsset(
                owner,workspace,"logo.png",sample
            );

            const otherLogo = await createImageAsset(
                owner,otherWorkspace,"other.png",sample
            );

            const template = await createTemplate(
                owner,workspace,{
                    name:"Sample Template",
                    filename:"sample.html",
                    html:"<main><h1>Documentation</h1></main>",
                }
            );

            const otherTemplate = await createTemplate(
                owner,otherWorkspace,{
                    name:"Other Template",
                    filename:"other.html",
                    html:"<main><h1>Other documentation</h1></main>",
                }
            );

            const input = {
                name:"Theme Design",
                designType:"theme",
                themeId:theme,
                logoImageId:logo.id,
            };

            await expect(saveLandingDesign(
                member,workspace,input
            )).rejects.toMatchObject({status:403});

            await expect(saveLandingDesign(
                owner,workspace,{
                    ...input,
                    themeId:otherTheme,
                }
            )).rejects.toMatchObject({status:404});

            await expect(saveLandingDesign(
                owner,workspace,{
                    ...input,
                    logoImageId:otherLogo.id,
                }
            )).rejects.toMatchObject({status:404});

            await expect(saveLandingDesign(
                owner,workspace,{
                    name:"Invalid Custom",
                    designType:"custom",
                    templateId:otherTemplate.id,
                }
            )).rejects.toMatchObject({status:404});

            const design = await saveLandingDesign(
                owner,workspace,input
            );

            expect(design.status).toBe("draft");
            expect(design.theme_id).toBe(theme);
            expect(design.logo_image_id).toBe(logo.id);

            const inventory = await listLandingDesigns(
                member,workspace
            );

            expect(inventory).toHaveLength(1);
            expect(inventory[0].theme_name).toBe("Test Theme");
            expect(inventory[0].logo_filename).toBe("logo.webp");

            expect(await listLandingDesigns(
                owner,otherWorkspace
            )).toEqual([]);

            await expect(deleteImageAsset(
                owner,workspace,logo.id
            )).rejects.toMatchObject({status:409});

            const updated = await saveLandingDesign(
                admin,workspace,{
                    name:"Custom Design",
                    designType:"custom",
                    templateId:template.id,
                    logoImageId:logo.id,
                },
                design.id
            );

            expect(updated.id).toBe(design.id);
            expect(updated.theme_id).toBeNull();
            expect(updated.template_id).toBe(template.id);

            await expect(manageTemplate(
                owner,workspace,{
                    action:"delete",
                    templateId:template.id,
                }
            )).rejects.toMatchObject({status:409});

            await expect(deleteLandingDesign(
                admin,workspace,design.id
            )).rejects.toMatchObject({status:403});

            await expect(deleteLandingDesign(
                member,workspace,design.id
            )).rejects.toMatchObject({status:403});

            await expect(deleteLandingDesign(
                owner,otherWorkspace,design.id
            )).rejects.toMatchObject({status:404});

            const detached = await saveLandingDesign(
                owner,workspace,{
                    name:"Custom Without Logo",
                    designType:"custom",
                    templateId:template.id,
                    logoImageId:null,
                },
                design.id
            );

            expect(detached.logo_image_id).toBeNull();

            await deleteImageAsset(
                owner,workspace,logo.id
            );

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [admin]
            );

            await expect(saveLandingDesign(
                admin,workspace,input
            )).rejects.toMatchObject({status:403});

            await deleteLandingDesign(
                owner,workspace,design.id
            );

            expect(await listLandingDesigns(
                owner,workspace
            )).toEqual([]);

            await manageTemplate(
                owner,workspace,{
                    action:"delete",
                    templateId:template.id,
                }
            );

            await expect(deleteLandingDesign(
                owner,workspace,design.id
            )).rejects.toMatchObject({status:404});

            const audit = await db.query(
                `SELECT action FROM audit_events
                 WHERE workspace_id=$1
                   AND action LIKE 'design.%'
                 ORDER BY created_at`,
                [workspace]
            );

            expect(
                audit.rows.map(row=>row.action)
            ).toEqual([
                "design.create",
                "design.update",
                "design.update",
                "design.delete",
            ]);

        } finally {
            const ids = [
                workspace,otherWorkspace
            ];

            for (const table of [
                "landing_designs",
                "image_assets",
                "custom_templates",
                "themes",
                "audit_events",
                "workspace_members",
            ]) {
                await db.query(
                    `DELETE FROM ${table}
                     WHERE workspace_id=ANY($1::uuid[])`,
                    [ids]
                );
            }

            await db.query(
                "DELETE FROM workspaces WHERE id=ANY($1::uuid[])",
                [ids]
            );

            await db.query(
                "DELETE FROM users WHERE id=ANY($1::uuid[])",
                [[owner,admin,member]]
            );
        }
    },20000);

});