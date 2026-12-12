import { describe,expect,it } from "vitest";
import { randomUUID,createHash } from "node:crypto";

import { db } from "./db";
import { createTemplate,listTemplates } from "./templates";

import {
    manageTemplate,
    templateManagementSchema,
} from "./template-management";

describe("template management",()=>{

    it("rejects unsupported actions",()=>{
        expect(templateManagementSchema.safeParse({
            action:"publish",
            templateId:randomUUID(),
        }).success).toBe(false);
    });

    it("rejects invalid template references",()=>{
        expect(templateManagementSchema.safeParse({
            action:"delete",
            templateId:"invalid",
        }).success).toBe(false);
    });

    it("rejects empty template names",()=>{
        expect(templateManagementSchema.safeParse({
            action:"rename",
            templateId:randomUUID(),
            name:" ",
        }).success).toBe(false);
    });

    it("rejects client-supplied publishing status",()=>{
        expect(templateManagementSchema.safeParse({
            action:"rename",
            templateId:randomUUID(),
            name:"Example",
            status:"published",
        }).success).toBe(false);
    });

    it("rejects oversized replacement HTML",()=>{
        expect(templateManagementSchema.safeParse({
            action:"replace",
            templateId:randomUUID(),
            name:"Example",
            filename:"landing.html",
            html:"a".repeat(262145),
        }).success).toBe(false);
    });

    it("rejects unauthorized mutations",async()=>{
        await expect(manageTemplate(
            randomUUID(),
            randomUUID(),
            {
                action:"delete",
                templateId:randomUUID(),
            }
        )).rejects.toMatchObject({status:403});
    });

    it("enforces the complete draft management lifecycle",async()=>{
        const owner = randomUUID();
        const admin = randomUUID();
        const member = randomUUID();

        const workspace = randomUUID();
        const otherWorkspace = randomUUID();

        try {
            for (const id of [owner,admin,member]) {
                await db.query(
                    `INSERT INTO users(
                        id,email,password_hash,display_name
                     )
                     VALUES($1,$2,'test-only','Management Test')`,
                    [id,id+"@example.invalid"]
                );
            }

            for (const id of [workspace,otherWorkspace]) {
                await db.query(
                    `INSERT INTO workspaces(id,name,slug)
                     VALUES($1,'Management Test',$2)`,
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

            const saved = await createTemplate(
                owner,workspace,{
                    name:"Original template",
                    filename:"original.html",
                    html:"<h1>Original documentation</h1>",
                }
            );

            const templateId = saved.id;

            await expect(manageTemplate(
                member,workspace,{
                    action:"rename",
                    templateId,
                    name:"Unauthorized",
                }
            )).rejects.toMatchObject({status:403});

            await expect(manageTemplate(
                owner,otherWorkspace,{
                    action:"rename",
                    templateId,
                    name:"Cross-workspace",
                }
            )).rejects.toMatchObject({status:404});

            const renamed = await manageTemplate(
                owner,workspace,{
                    action:"rename",
                    templateId,
                    name:"Renamed template",
                }
            );

            expect(renamed.template.name)
                .toBe("Renamed template");

            expect(renamed.template.sha256)
                .toBe(saved.sha256);

            const replacement = await manageTemplate(
                admin,workspace,{
                    action:"replace",
                    templateId,
                    name:"Updated template",
                    filename:"updated.html",
                    html:"<h1>Updated documentation</h1><script>alert(1)</script>",
                }
            );

            expect(replacement.template.id)
                .toBe(templateId);

            expect(replacement.template.status)
                .toBe("draft");

            expect(replacement.template.sanitized)
                .toBe(true);

            expect(replacement.template.sha256)
                .not.toBe(saved.sha256);

            const stored = await db.query(
                `SELECT sanitized_html,sha256,size_bytes
                 FROM custom_templates
                 WHERE id=$1`,
                [templateId]
            );

            const row = stored.rows[0];

            expect(row.sanitized_html)
                .toContain("Updated documentation");

            expect(row.sanitized_html)
                .not.toContain("<script");

            expect(row.sha256).toBe(
                createHash("sha256")
                    .update(row.sanitized_html,"utf8")
                    .digest("hex")
            );

            expect(row.size_bytes).toBe(
                Buffer.byteLength(
                    row.sanitized_html,"utf8"
                )
            );

            await expect(manageTemplate(
                owner,workspace,{
                    action:"replace",
                    templateId,
                    name:"Invalid replacement",
                    filename:"invalid.html",
                    html:"<script>alert(1)</script>",
                }
            )).rejects.toMatchObject({status:400});

            const preserved = await listTemplates(
                owner,workspace
            );

            expect(preserved).toHaveLength(1);

            expect(preserved[0].sha256)
                .toBe(replacement.template.sha256);

            await expect(manageTemplate(
                admin,workspace,{
                    action:"delete",
                    templateId,
                }
            )).rejects.toMatchObject({status:403});

            await expect(manageTemplate(
                member,workspace,{
                    action:"delete",
                    templateId,
                }
            )).rejects.toMatchObject({status:403});

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [admin]
            );

            await expect(manageTemplate(
                admin,workspace,{
                    action:"rename",
                    templateId,
                    name:"Disabled account",
                }
            )).rejects.toMatchObject({status:403});

            const deleted = await manageTemplate(
                owner,workspace,{
                    action:"delete",
                    templateId,
                }
            );

            expect(deleted.action).toBe("delete");

            expect(await listTemplates(
                owner,workspace
            )).toEqual([]);

            await expect(manageTemplate(
                owner,workspace,{
                    action:"delete",
                    templateId,
                }
            )).rejects.toMatchObject({status:404});

            const audit = await db.query(
                `SELECT action FROM audit_events
                 WHERE workspace_id=$1`,
                [workspace]
            );

            const actions = audit.rows.map(
                row=>row.action
            );

            expect(actions.sort()).toEqual([
                "template.delete",
                "template.import",
                "template.rename",
                "template.replace",
            ].sort());

        } finally {
            const ids = [workspace,otherWorkspace];

            for (const table of [
                "custom_templates",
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
    },15000);
});