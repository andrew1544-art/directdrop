const assert = require("node:assert/strict");
const { randomUUID,createHash } = require("node:crypto");
const { Client } = require("pg");
const sharp = require("sharp");

const db = new Client({
    connectionString:process.env.DATABASE_URL,
});

function pass(label) {
    console.log(label+": PASS");
}

async function reject(sql,params,code,label) {
    await db.query("SAVEPOINT expected_failure");

    let error;

    try {
        await db.query(sql,params);
    } catch(caught) {
        error=caught;
    } finally {
        await db.query(
            "ROLLBACK TO SAVEPOINT expected_failure"
        );

        await db.query(
            "RELEASE SAVEPOINT expected_failure"
        );
    }

    assert.ok(error,label+" unexpectedly succeeded");
    assert.equal(error.code,code,label);

    pass(label);
}

async function main() {
    await db.connect();

    try {
        await db.query("BEGIN");

        const owner = randomUUID();
        const workspace = randomUUID();
        const otherWorkspace = randomUUID();

        await db.query(
            `INSERT INTO users(
                id,email,password_hash,display_name
             )
             VALUES($1,$2,'test-only','Design Acceptance')`,
            [owner,owner+"@example.invalid"]
        );

        for (const id of [workspace,otherWorkspace]) {
            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,'Design Acceptance',$2)`,
                [id,id]
            );

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 )
                 VALUES($1,$2,'owner')`,
                [id,owner]
            );
        }

        const theme = randomUUID();
        const otherTheme = randomUUID();

        for (const [id,ws] of [
            [theme,workspace],
            [otherTheme,otherWorkspace],
        ]) {
            await db.query(
                `INSERT INTO themes(
                    id,workspace_id,name,config
                 )
                 VALUES($1,$2,'Acceptance Theme','{}')`,
                [id,ws]
            );
        }

        const template = randomUUID();
        const otherTemplate = randomUUID();

        const html =
            "<main><h1>Sample documentation</h1></main>";

        const htmlHash = createHash("sha256")
            .update(html)
            .digest("hex");

        for (const [id,ws] of [
            [template,workspace],
            [otherTemplate,otherWorkspace],
        ]) {
            await db.query(
                `INSERT INTO custom_templates(
                    id,workspace_id,created_by,
                    name,filename,sanitized_html,
                    sha256,size_bytes,sanitized
                 )
                 VALUES(
                    $1,$2,$3,
                    'Acceptance Template','sample.html',
                    $4,$5,$6,FALSE
                 )`,
                [
                    id,ws,owner,html,htmlHash,
                    Buffer.byteLength(html),
                ]
            );
        }

        const logo = randomUUID();
        const otherLogo = randomUUID();

        const image = await sharp({
            create:{
                width:120,
                height:80,
                channels:3,
                background:"#2563EB",
            },
        }).webp().toBuffer();

        const imageHash = createHash("sha256")
            .update(image)
            .digest("hex");

        for (const [id,ws] of [
            [logo,workspace],
            [otherLogo,otherWorkspace],
        ]) {
            await db.query(
                `INSERT INTO image_assets(
                    id,workspace_id,created_by,
                    filename,content_type,image_data,
                    width,height,size_bytes,sha256
                 )
                 VALUES(
                    $1,$2,$3,
                    'sample-logo.webp','image/webp',
                    $4,120,80,$5,$6
                 )`,
                [
                    id,ws,owner,image,
                    image.length,imageHash,
                ]
            );
        }

        pass("TEMPORARY DESIGN FIXTURES");

        const insert = `
            INSERT INTO landing_designs(
                workspace_id,created_by,name,
                design_type,theme_id,template_id,
                logo_image_id
            )
            VALUES(
                $1,$2,'Acceptance Design',
                $3,$4,$5,$6
            )
            RETURNING *
        `;

        const themed = await db.query(
            insert,
            [workspace,owner,"theme",theme,null,logo]
        );

        assert.equal(themed.rowCount,1);
        assert.equal(themed.rows[0].theme_id,theme);
        assert.equal(themed.rows[0].logo_image_id,logo);
        assert.equal(themed.rows[0].status,"draft");

        pass("THEME DESIGN PERSISTENCE");
        pass("THEME LOGO ASSIGNMENT");
        pass("DEFAULT DRAFT STATUS");

        const custom = await db.query(
            insert,
            [workspace,owner,"custom",null,template,logo]
        );

        assert.equal(custom.rowCount,1);
        assert.equal(custom.rows[0].template_id,template);
        assert.equal(custom.rows[0].logo_image_id,logo);

        pass("CUSTOM DESIGN PERSISTENCE");
        pass("CUSTOM DESIGN LOGO ASSIGNMENT");

        const noLogo = await db.query(
            insert,
            [workspace,owner,"theme",theme,null,null]
        );

        assert.equal(noLogo.rows[0].logo_image_id,null);

        pass("OPTIONAL LOGO SUPPORT");

        await reject(
            insert,
            [workspace,owner,"theme",null,null,null],
            "23514",
            "MISSING THEME REJECTED"
        );

        await reject(
            insert,
            [workspace,owner,"custom",null,null,null],
            "23514",
            "MISSING TEMPLATE REJECTED"
        );

        await reject(
            insert,
            [workspace,owner,"theme",theme,template,logo],
            "23514",
            "CONFLICTING DESIGN REFERENCES REJECTED"
        );

        await reject(
            insert,
            [workspace,owner,"unknown",theme,null,logo],
            "23514",
            "UNSUPPORTED DESIGN TYPE REJECTED"
        );

        await reject(
            insert,
            [workspace,owner,"theme",otherTheme,null,logo],
            "23503",
            "CROSS-WORKSPACE THEME REJECTED"
        );

        await reject(
            insert,
            [workspace,owner,"custom",null,otherTemplate,logo],
            "23503",
            "CROSS-WORKSPACE TEMPLATE REJECTED"
        );

        await reject(
            insert,
            [workspace,owner,"theme",theme,null,otherLogo],
            "23503",
            "CROSS-WORKSPACE LOGO REJECTED"
        );

        await reject(
            insert,
            [workspace,randomUUID(),"theme",theme,null,logo],
            "23503",
            "INVALID CREATOR REJECTED"
        );

        await reject(
            `UPDATE landing_designs
             SET status='published'
             WHERE id=$1`,
            [themed.rows[0].id],
            "23514",
            "UNAUTHORIZED PUBLICATION STATE REJECTED"
        );

        await reject(
            "DELETE FROM image_assets WHERE id=$1",
            [logo],
            "23503",
            "ASSIGNED LOGO DELETION BLOCKED"
        );

        await reject(
            "DELETE FROM custom_templates WHERE id=$1",
            [template],
            "23503",
            "ASSIGNED TEMPLATE DELETION BLOCKED"
        );

        await reject(
            "DELETE FROM themes WHERE id=$1",
            [theme],
            "23503",
            "ASSIGNED THEME DELETION BLOCKED"
        );

        await db.query(
            `UPDATE landing_designs
             SET logo_image_id=NULL,updated_at=NOW()
             WHERE id=$1 AND workspace_id=$2`,
            [themed.rows[0].id,workspace]
        );

        const detached = await db.query(
            `SELECT logo_image_id
             FROM landing_designs
             WHERE id=$1`,
            [themed.rows[0].id]
        );

        assert.equal(
            detached.rows[0].logo_image_id,
            null
        );

        pass("LOGO DETACHMENT");

        await reject(
            "DELETE FROM image_assets WHERE id=$1",
            [logo],
            "23503",
            "SHARED LOGO REFERENCE PRESERVED"
        );

        await db.query(
            `UPDATE landing_designs
             SET logo_image_id=NULL
             WHERE id=$1`,
            [custom.rows[0].id]
        );

        const deleted = await db.query(
            `DELETE FROM image_assets
             WHERE id=$1
             RETURNING id`,
            [logo]
        );

        assert.equal(deleted.rowCount,1);

        pass("UNREFERENCED LOGO DELETION");

        const preserved = await db.query(
            `SELECT COUNT(*) AS count
             FROM landing_designs
             WHERE workspace_id=$1`,
            [workspace]
        );

        assert.equal(
            Number(preserved.rows[0].count),
            3
        );

        pass("DESIGNS PRESERVED AFTER LOGO DETACHMENT");

    } finally {
        try {
            await db.query("ROLLBACK");

            const result = await db.query(
                `SELECT COUNT(*) AS count
                 FROM landing_designs d
                 JOIN workspaces w
                   ON w.id=d.workspace_id
                 WHERE w.name='Design Acceptance'`
            );

            assert.equal(
                Number(result.rows[0].count),
                0
            );

            pass("TEMPORARY DESIGN DATA CLEANUP");

        } finally {
            await db.end();
        }
    }
}

main().catch(error=>{
    console.error(error);
    process.exitCode=1;
});