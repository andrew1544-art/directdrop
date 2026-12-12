import { describe,expect,it } from "vitest";
import { randomUUID } from "node:crypto";
import sharp from "sharp";

import { db } from "./db";

import {
    createImageAsset,
    listImageAssets,
    readImageAsset,
} from "./image-assets";

import {
    imageManagementSchema,
    deleteImageAsset,
} from "./image-management";

describe("image management",()=>{

    it("rejects unsupported management actions",()=>{
        expect(imageManagementSchema.safeParse({
            imageId:randomUUID(),
            action:"publish",
        }).success).toBe(false);
    });

    it("rejects invalid image references",async()=>{
        await expect(deleteImageAsset(
            randomUUID(),
            randomUUID(),
            "invalid"
        )).rejects.toMatchObject({status:400});
    });

    it("rejects unexpected management fields",()=>{
        expect(imageManagementSchema.safeParse({
            imageId:randomUUID(),
            action:"delete",
            public:true,
        }).success).toBe(false);
    });

    it("rejects unauthorized deletion",async()=>{
        await expect(deleteImageAsset(
            randomUUID(),
            randomUUID(),
            randomUUID()
        )).rejects.toMatchObject({status:403});
    });

    it("enforces the persistent image deletion lifecycle",async()=>{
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
                     VALUES(
                        $1,$2,'test-only','Image Management'
                     )`,
                    [id,id+"@example.invalid"]
                );
            }

            for (const id of [
                workspace,otherWorkspace
            ]) {
                await db.query(
                    `INSERT INTO workspaces(id,name,slug)
                     VALUES($1,'Image Management',$2)`,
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

            const sample = await sharp({
                create:{
                    width:120,
                    height:80,
                    channels:3,
                    background:"#2563EB",
                },
            }).png().toBuffer();

            const image = await createImageAsset(
                owner,workspace,"delete-test.png",sample
            );

            await expect(deleteImageAsset(
                admin,workspace,image.id
            )).rejects.toMatchObject({status:403});

            await expect(deleteImageAsset(
                member,workspace,image.id
            )).rejects.toMatchObject({status:403});

            await expect(deleteImageAsset(
                owner,otherWorkspace,image.id
            )).rejects.toMatchObject({status:404});

            expect(await listImageAssets(
                owner,workspace
            )).toHaveLength(1);

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [owner]
            );

            await expect(deleteImageAsset(
                owner,workspace,image.id
            )).rejects.toMatchObject({status:403});

            await db.query(
                "UPDATE users SET disabled=FALSE WHERE id=$1",
                [owner]
            );

            const deleted = await deleteImageAsset(
                owner,workspace,image.id
            );

            expect(deleted.id).toBe(image.id);
            expect(deleted.sha256).toBe(image.sha256);

            expect(await listImageAssets(
                owner,workspace
            )).toEqual([]);

            await expect(readImageAsset(
                owner,workspace,image.id
            )).rejects.toMatchObject({status:404});

            await expect(deleteImageAsset(
                owner,workspace,image.id
            )).rejects.toMatchObject({status:404});

            const audit = await db.query(
                `SELECT metadata
                 FROM audit_events
                 WHERE workspace_id=$1
                   AND action='image.delete'`,
                [workspace]
            );

            expect(audit.rowCount).toBe(1);

            expect(
                audit.rows[0].metadata.imageId
            ).toBe(image.id);

            const usage = await db.query(
                `SELECT COALESCE(SUM(size_bytes),0) AS bytes
                 FROM image_assets
                 WHERE workspace_id=$1`,
                [workspace]
            );

            expect(
                Number(usage.rows[0].bytes)
            ).toBe(0);

        } finally {
            const ids = [
                workspace,otherWorkspace
            ];

            for (const table of [
                "image_assets",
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