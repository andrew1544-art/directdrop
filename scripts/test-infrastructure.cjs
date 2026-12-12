const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { Client } = require("pg");

const {
    S3Client,
    HeadBucketCommand,
    CreateBucketCommand,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");

async function main() {
    const db = new Client({
        connectionString: process.env.DATABASE_URL
    });

    await db.connect();

    try {
        const result = await db.query(
            "SELECT current_database() AS db"
        );

        assert.equal(result.rows[0].db, "directdrop");

        await db.query("BEGIN");

        try {
            await db.query(
                "CREATE TEMP TABLE acceptance_test (value TEXT)"
            );

            await db.query(
                "INSERT INTO acceptance_test VALUES ($1)",
                ["directdrop"]
            );

            const check = await db.query(
                "SELECT value FROM acceptance_test"
            );

            assert.equal(check.rows[0].value, "directdrop");

            console.log("DATABASE READ/WRITE: PASS");
        } finally {
            await db.query("ROLLBACK");
        }
    } finally {
        await db.end();
    }

    const s3 = new S3Client({
        endpoint: process.env.S3_ENDPOINT,
        region: process.env.S3_REGION,
        forcePathStyle: true,
        credentials: {
            accessKeyId: process.env.S3_ACCESS_KEY_ID,
            secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
        }
    });

    const Bucket = process.env.S3_BUCKET;
    const Key = "acceptance/" + crypto.randomUUID() + ".txt";
    const Body = Buffer.from("Direct Drop storage acceptance");

    try {
        try {
            await s3.send(new HeadBucketCommand({ Bucket }));
        } catch (error) {
            if (error.$metadata?.httpStatusCode !== 404) {
                throw error;
            }

            await s3.send(new CreateBucketCommand({ Bucket }));
        }

        console.log("BUCKET INITIALIZATION: PASS");

        await s3.send(new PutObjectCommand({
            Bucket,
            Key,
            Body,
            ContentType: "text/plain"
        }));

        console.log("OBJECT UPLOAD: PASS");

        try {
            const response = await s3.send(
                new GetObjectCommand({ Bucket, Key })
            );

            const received = Buffer.from(
                await response.Body.transformToByteArray()
            );

            const hash = data =>
                crypto.createHash("sha256")
                    .update(data)
                    .digest("hex");

            assert.deepEqual(received, Body);
            assert.equal(hash(received), hash(Body));

            console.log("OBJECT DOWNLOAD: PASS");
            console.log("SHA256 INTEGRITY: PASS");

            const anonymous = await fetch(
                process.env.S3_ENDPOINT + "/" + Bucket + "/" + Key
            );

            assert.ok([401, 403].includes(anonymous.status));

            console.log("ANONYMOUS ACCESS DENIED: PASS");
        } finally {
            await s3.send(
                new DeleteObjectCommand({ Bucket, Key })
            );

            console.log("TEST OBJECT CLEANUP: PASS");
        }
    } finally {
        s3.destroy();
    }
}

main().catch(error => {
    console.error(error.name, error.message);
    process.exit(1);
});