import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { db } from "./db";

import {
    listThemes,
    saveTheme,
} from "./themes";

import { defaultTheme } from "./theme-validation";

const input = {
    name:"Temporary acceptance theme",
    config:defaultTheme,
};

describe("persistent theme service", () => {

    it("rejects invalid workspace references", async () => {
        await expect(saveTheme(
            randomUUID(),"invalid",input
        )).rejects.toMatchObject({status:400});
    });

    it("rejects invalid configuration", async () => {
        await expect(saveTheme(
            randomUUID(),
            randomUUID(),
            {
                ...input,
                config:{
                    ...defaultTheme,
                    primaryColor:"invalid",
                },
            }
        )).rejects.toMatchObject({status:400});
    });

    it("rejects unauthorized creation", async () => {
        await expect(saveTheme(
            randomUUID(),
            randomUUID(),
            input
        )).rejects.toMatchObject({status:403});
    });

    it("rejects unauthorized updates", async () => {
        await expect(saveTheme(
            randomUUID(),
            randomUUID(),
            input,
            randomUUID()
        )).rejects.toMatchObject({status:403});
    });

    it("returns no themes for unrelated accounts", async () => {
        expect(await listThemes(
            randomUUID(),
            randomUUID()
        )).toEqual([]);
    });

    it("persists themes and enforces workspace roles", async () => {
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
                     VALUES($1,$2,'test-only','Theme Test')`,
                    [id,id+"@example.invalid"]
                );
            }

            for (const id of [workspace,otherWorkspace]) {
                await db.query(
                    `INSERT INTO workspaces(id,name,slug)
                     VALUES($1,'Theme Test',$2)`,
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

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 ) VALUES($1,$2,'owner')`,
                [otherWorkspace,owner]
            );

            await expect(saveTheme(
                member,workspace,input
            )).rejects.toMatchObject({status:403});

            const created = await saveTheme(
                owner,workspace,input
            );

            expect(created.name).toBe(input.name);
            expect(created.config).toEqual(defaultTheme);

            const inventory = await listThemes(
                member,workspace
            );

            expect(inventory).toHaveLength(1);
            expect(inventory[0].id).toBe(created.id);

            expect(await listThemes(
                owner,otherWorkspace
            )).toEqual([]);

            await expect(saveTheme(
                owner,
                otherWorkspace,
                input,
                created.id
            )).rejects.toMatchObject({status:404});

            await expect(saveTheme(
                member,
                workspace,
                input,
                created.id
            )).rejects.toMatchObject({status:403});

            const updated = await saveTheme(
                admin,
                workspace,
                {
                    name:"Updated acceptance theme",
                    config:{
                        ...defaultTheme,
                        primaryColor:"#FF6600",
                        layout:"split",
                    },
                },
                created.id
            );

            expect(updated.id).toBe(created.id);
            expect(updated.name)
                .toBe("Updated acceptance theme");

            expect(updated.config.primaryColor)
                .toBe("#FF6600");

            const persisted = await listThemes(
                owner,workspace
            );

            expect(persisted[0].config.layout)
                .toBe("split");

            const audit = await db.query(
                `SELECT action FROM audit_events
                 WHERE workspace_id=$1`,
                [workspace]
            );

            expect(audit.rows.map(row=>row.action))
                .toEqual(expect.arrayContaining([
                    "theme.create",
                    "theme.update",
                ]));

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [admin]
            );

            expect(await listThemes(
                admin,workspace
            )).toEqual([]);

            await expect(saveTheme(
                admin,workspace,input
            )).rejects.toMatchObject({status:403});

        } finally {
            const ids = [workspace,otherWorkspace];

            for (const table of [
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
    },15000);
});