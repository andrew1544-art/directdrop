import { describe, expect, it } from "vitest";

import {
    randomUUID,
    generateKeyPairSync,
    createHash,
} from "node:crypto";

import { db } from "./db";

import {
    normalizePublisherKey,
    publisherInputSchema,
    registerPublisher,
    listPublishers,
    revokePublisher,
} from "./publisher-registry";

const pair = generateKeyPairSync("ed25519");

const publicPem = pair.publicKey.export({
    type:"spki",
    format:"pem",
}).toString();

const fingerprint = createHash("sha256")
    .update(pair.publicKey.export({
        type:"spki",
        format:"der",
    }))
    .digest("hex");

describe("publisher registry service", () => {

    it("normalizes genuine public keys", () => {
        const result = normalizePublisherKey(publicPem);

        expect(result.fingerprint).toBe(fingerprint);
        expect(result.publicKeyPem).toBe(publicPem);
    });

    it("rejects malformed public keys", () => {
        expect(() => normalizePublisherKey("invalid"))
            .toThrow();
    });

    it("rejects private key input", () => {
        const pem = pair.privateKey.export({
            type:"pkcs8",
            format:"pem",
        }).toString();

        expect(() => normalizePublisherKey(pem))
            .toThrow();
    });

    it("rejects unsupported algorithms", () => {
        const rsa = generateKeyPairSync("rsa",{
            modulusLength:2048,
        });

        const pem = rsa.publicKey.export({
            type:"spki",
            format:"pem",
        }).toString();

        expect(() => normalizePublisherKey(pem))
            .toThrow();
    });

    it("rejects additional PEM blocks", () => {
        expect(() =>
            normalizePublisherKey(publicPem + publicPem)
        ).toThrow();
    });

    it("rejects client-supplied authorization status", () => {
        expect(publisherInputSchema.safeParse({
            publisherName:"Test",
            publicKeyPem:publicPem,
            status:"authorized",
        }).success).toBe(false);
    });

    it("rejects unauthorized registration", async () => {
        await expect(registerPublisher(
            randomUUID(),
            randomUUID(),
            {
                publisherName:"Test",
                publicKeyPem:publicPem,
            }
        )).rejects.toMatchObject({status:403});
    });

    it("returns empty inventory for unrelated users", async () => {
        expect(await listPublishers(
            randomUUID(),
            randomUUID()
        )).toEqual([]);
    });

    it("rejects unauthorized revocation", async () => {
        await expect(revokePublisher(
            randomUUID(),
            randomUUID(),
            randomUUID()
        )).rejects.toMatchObject({status:403});
    });

    it("enforces persistent registry authorization and revocation", async () => {
        const owner = randomUUID();
        const member = randomUUID();
        const workspace = randomUUID();

        try {
            await db.query(
                `INSERT INTO users(
                    id,email,password_hash,display_name
                 ) VALUES
                    ($1,$2,'test-only','Registry Owner'),
                    ($3,$4,'test-only','Registry Member')`,
                [
                    owner,
                    owner+"@example.invalid",
                    member,
                    member+"@example.invalid",
                ]
            );

            await db.query(
                `INSERT INTO workspaces(id,name,slug)
                 VALUES($1,'Registry Test',$2)`,
                [workspace,workspace]
            );

            await db.query(
                `INSERT INTO workspace_members(
                    workspace_id,user_id,role
                 ) VALUES
                    ($1,$2,'owner'),
                    ($1,$3,'member')`,
                [workspace,owner,member]
            );

            const input = {
                publisherName:"Temporary publisher",
                publicKeyPem:publicPem,
            };

            await expect(registerPublisher(
                member,workspace,input
            )).rejects.toMatchObject({status:403});

            const publisher = await registerPublisher(
                owner,workspace,input
            );

            expect(publisher.status).toBe("pending");

            expect(publisher.fingerprint)
                .toBe(fingerprint);

            await expect(registerPublisher(
                owner,workspace,input
            )).rejects.toMatchObject({status:409});

            const inventory = await listPublishers(
                owner,workspace
            );

            expect(inventory).toHaveLength(1);

            expect(inventory[0])
                .not.toHaveProperty("public_key_pem");

            expect(await listPublishers(
                randomUUID(),workspace
            )).toEqual([]);

            await expect(revokePublisher(
                member,workspace,publisher.id
            )).rejects.toMatchObject({status:403});

            const revoked = await revokePublisher(
                owner,workspace,publisher.id
            );

            expect(revoked.status).toBe("revoked");

            await expect(revokePublisher(
                owner,workspace,publisher.id
            )).rejects.toMatchObject({status:404});

            const persisted = await listPublishers(
                owner,workspace
            );

            expect(persisted[0].status)
                .toBe("revoked");

            const audit = await db.query(
                `SELECT action FROM audit_events
                 WHERE workspace_id=$1`,
                [workspace]
            );

            expect(audit.rows.map(row => row.action))
                .toEqual(expect.arrayContaining([
                    "publisher.register",
                    "publisher.revoke",
                ]));

        } finally {
            await db.query(
                "DELETE FROM publisher_keys WHERE workspace_id=$1",
                [workspace]
            );

            await db.query(
                "DELETE FROM audit_events WHERE workspace_id=$1",
                [workspace]
            );

            await db.query(
                "DELETE FROM workspace_members WHERE workspace_id=$1",
                [workspace]
            );

            await db.query(
                "DELETE FROM workspaces WHERE id=$1",
                [workspace]
            );

            await db.query(
                "DELETE FROM users WHERE id=ANY($1::uuid[])",
                [[owner,member]]
            );
        }
    },15000);
});