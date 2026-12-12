import { describe,expect,it } from "vitest";
import { randomUUID,createHash } from "node:crypto";
import sharp from "sharp";

import { db } from "./db";

import {
    createImageAsset,
    listImageAssets,
    readImageAsset,
} from "./image-assets";

async function sample() {
    return sharp({
        create:{
            width:120,
            height:80,
            channels:3,
            background:"#2563EB",
        }
    }).png().toBuffer();
}

describe("private image assets",()=>{

    it("rejects invalid workspace references",async()=>{
        await expect(listImageAssets(
            randomUUID(),"invalid"
        )).rejects.toMatchObject({status:400});
    });

    it("rejects unauthorized image creation",async()=>{
        await expect(createImageAsset(
            randomUUID(),
            randomUUID(),
            "sample.png",
            await sample()
        )).rejects.toMatchObject({status:403});
    });

    it("rejects unauthorized image reads",async()=>{
        await expect(readImageAsset(
            randomUUID(),
            randomUUID(),
            randomUUID()
        )).rejects.toMatchObject({status:404});
    });

    it("persists private images and enforces workspace isolation",async()=>{
        const owner = randomUUID();
        const admin = randomUUID();
        const member = randomUUID();
        const outsider = randomUUID();

        const workspace = randomUUID();
        const otherWorkspace = randomUUID();

        try {
            for (const id of [
                owner,admin,member,outsider
            ]) {
                await db.query(
                    `INSERT INTO users(
                        id,email,password_hash,display_name
                     )
                     VALUES($1,$2,'test-only','Image Test')`,
                    [id,id+"@example.invalid"]
                );
            }

            for (const id of [
                workspace,otherWorkspace
            ]) {
                await db.query(
                    `INSERT INTO workspaces(id,name,slug)
                     VALUES($1,'Image Test',$2)`,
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
                [otherWorkspace,outsider]
            );

            const source = await sample();

            await expect(createImageAsset(
                member,workspace,"sample.png",source
            )).rejects.toMatchObject({status:403});

            await expect(createImageAsset(
                outsider,workspace,"sample.png",source
            )).rejects.toMatchObject({status:403});

            await expect(createImageAsset(
                owner,workspace,"invalid.png",
                Buffer.from("Not an image")
            )).rejects.toMatchObject({status:400});

            const asset = await createImageAsset(
                owner,workspace,"sample.png",source
            );

            expect(asset.filename).toBe("sample.webp");
            expect(asset.content_type).toBe("image/webp");
            expect(asset.width).toBe(120);
            expect(asset.height).toBe(80);

            expect(asset).not.toHaveProperty(
                "image_data"
            );

            const inventory = await listImageAssets(
                member,workspace
            );

            expect(inventory).toHaveLength(1);

            expect(inventory[0]).not.toHaveProperty(
                "image_data"
            );

            expect(await listImageAssets(
                outsider,workspace
            )).toEqual([]);

            const loaded = await readImageAsset(
                member,workspace,asset.id
            );

            expect(
                (await sharp(loaded.data).metadata()).format
            ).toBe("webp");

            expect(loaded.sha256).toBe(
                createHash("sha256")
                    .update(loaded.data)
                    .digest("hex")
            );

            await expect(readImageAsset(
                outsider,workspace,asset.id
            )).rejects.toMatchObject({status:404});

            await expect(readImageAsset(
                outsider,otherWorkspace,asset.id
            )).rejects.toMatchObject({status:404});

            const altered = Buffer.from(loaded.data);
            altered[altered.length-1]^=1;

            await db.query(
                `UPDATE image_assets
                 SET image_data=$2
                 WHERE id=$1`,
                [asset.id,altered]
            );

            await expect(readImageAsset(
                owner,workspace,asset.id
            )).rejects.toMatchObject({status:409});

            await db.query(
                `UPDATE image_assets
                 SET image_data=$2
                 WHERE id=$1`,
                [asset.id,loaded.data]
            );

            const second = await createImageAsset(
                admin,workspace,"second.png",source
            );

            expect(second.id).not.toBe(asset.id);

            const audit = await db.query(
                `SELECT action FROM audit_events
                 WHERE workspace_id=$1
                   AND action='image.create'`,
                [workspace]
            );

            expect(audit.rowCount).toBe(2);

            await db.query(
                "UPDATE users SET disabled=TRUE WHERE id=$1",
                [admin]
            );

            await expect(createImageAsset(
                admin,workspace,"sample.png",source
            )).rejects.toMatchObject({status:403});

            await expect(readImageAsset(
                admin,workspace,asset.id
            )).rejects.toMatchObject({status:404});

            expect(await listImageAssets(
                admin,workspace
            )).toEqual([]);

            // Fill only the temporary workspace quota.
            await db.query(
                `INSERT INTO image_assets(
                    workspace_id,created_by,filename,
                    content_type,image_data,width,height,
                    size_bytes,sha256
                 )
                 SELECT
                    workspace_id,created_by,filename,
                    content_type,image_data,width,height,
                    size_bytes,sha256
                 FROM image_assets
                 CROSS JOIN generate_series(1,48)
                 WHERE id=$1`,
                [asset.id]
            );

            await expect(createImageAsset(
                owner,workspace,"quota.png",source
            )).rejects.toMatchObject({status:409});

            expect(await listImageAssets(
                owner,workspace
            )).toHaveLength(50);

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
                [[owner,admin,member,outsider]]
            );
        }
    },20000);
});