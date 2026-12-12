import { describe, expect, it } from "vitest";
import { randomUUID,createHash } from "node:crypto";

import { db } from "./db";

import {
    createTemplate,
    listTemplates,
} from "./templates";

const input = {
    name:"Acceptance template",
    filename:"landing.html",
    html:"<main><h1>Documentation</h1><script>alert(1)</script></main>",
};

describe("persistent custom templates",()=>{

    it("rejects invalid workspace references",async()=>{
        await expect(createTemplate(
            randomUUID(),"invalid",input
        )).rejects.toMatchObject({status:400});
    });

    it("rejects unauthorized imports",async()=>{
        await expect(createTemplate(
            randomUUID(),randomUUID(),input
        )).rejects.toMatchObject({status:403});
    });

    it("rejects invalid templates",async()=>{
        await expect(createTemplate(
            randomUUID(),
            randomUUID(),
            {...input,html:""}
        )).rejects.toMatchObject({status:400});
    });

    it("rejects client publishing status",async()=>{
        await expect(createTemplate(
            randomUUID(),
            randomUUID(),
            {...input,status:"published"}
        )).rejects.toMatchObject({status:400});
    });

    it("returns no unrelated workspace inventory",async()=>{
        expect(await listTemplates(
            randomUUID(),randomUUID()
        )).toEqual([]);
    });

    it("persists sanitized drafts with workspace isolation",async()=>{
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
                     VALUES($1,$2,'test-only','Template Test')`,
                    [id,id+"@example.invalid"]
                );
            }

            for (const id of [workspace,otherWorkspace]) {
                await db.query(
                    `INSERT INTO workspaces(id,name,slug)
                     VALUES($1,'Template Test',$2)`,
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
                     ) VALUES($1,$2,$3)`,
                    [workspace,id,role]
                );
            }

            await expect(createTemplate(
                member,workspace,input
            )).rejects.toMatchObject({status:403});

            const saved = await createTemplate(
                owner,workspace,input
            );

            expect(saved.status).toBe("draft");
            expect(saved.sanitized).toBe(true);

            const stored = await db.query(
                `SELECT sanitized_html,sha256,size_bytes
                 FROM custom_templates
                 WHERE workspace_id=$1 AND id=$2`,
                [workspace,saved.id]
            );

            expect(stored.rowCount).toBe(1);

            const row = stored.rows[0];

            expect(row.sanitized_html)
                .toContain("<h1>Documentation</h1>");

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

            const inventory = await listTemplates(
                member,workspace
            );

            expect(inventory).toHaveLength(1);
            expect(inventory[0].id).toBe(saved.id);

            expect(inventory[0])
                .not.toHaveProperty("sanitized_html");

            expect(await listTemplates(
                owner,otherWorkspace
            )).toEqual([]);

            await expect(createTemplate(
                owner,otherWorkspace,input
            )).rejects.toMatchObject({status:403});

            const adminTemplate = await createTemplate(
                admin,workspace,{
                    ...input,
                    name:"Administrator template",
                }
            );

            expect(adminTemplate.status).toBe("draft");

            const audit = await db.query(
                `SELECT action FROM audit_events
                 WHERE workspace_id=$1
                   AND action='template.import'`,
                [workspace]
            );

            expect(audit.rowCount).toBe(2);

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [owner]
            );

            expect(await listTemplates(
                owner,workspace
            )).toEqual([]);

            await expect(createTemplate(
                owner,workspace,input
            )).rejects.toMatchObject({status:403});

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