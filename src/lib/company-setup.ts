import { db } from "@/lib/db";
import { z } from "zod";
import bcrypt from "bcryptjs";
import {
    createHash,
    timingSafeEqual
} from "node:crypto";

export const companySetupSchema = z.object({
    companyName: z.string().trim().min(2).max(100),
    username: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_.-]{2,59}$/),
    email: z.string().trim().email().max(254),
    password: z.string().min(14).max(72),
    confirmPassword: z.string().max(72),
    setupKey: z.string().min(32).max(256)
}).strict().superRefine((value,ctx)=>{
    if (value.password !== value.confirmPassword) {
        ctx.addIssue({
            code:"custom",
            path:["confirmPassword"],
            message:"Passwords do not match."
        });
    }

    if (Buffer.byteLength(value.password,"utf8")>72) {
        ctx.addIssue({
            code:"custom",
            path:["password"],
            message:"Password exceeds 72 UTF-8 bytes."
        });
    }
});

export class SetupError extends Error {
    constructor(
        public readonly status:number,
        message:string
    ) {
        super(message);
    }
}

function validSetupKey(value:string):boolean {
    const configured=process.env.COMPANY_SETUP_KEY;

    if (!configured || configured.length<32) {
        return false;
    }

    const digest=(input:string)=>
        createHash("sha256").update(input).digest();

    return timingSafeEqual(
        digest(value),
        digest(configured)
    );
}

export async function companySetupStatus() {
    const result=await db.query(`
        SELECT completed
        FROM installation_setup
        WHERE singleton=TRUE
    `);

    if (result.rowCount!==1) {
        throw new SetupError(
            503,
            "Installation setup is unavailable."
        );
    }

    return {
        completed:result.rows[0].completed===true
    };
}

export async function registerCompany(input:unknown) {
    const parsed=companySetupSchema.safeParse(input);

    if (!parsed.success) {
        throw new SetupError(
            400,
            "Invalid company registration details."
        );
    }

    const value=parsed.data;

    if (!validSetupKey(value.setupKey)) {
        throw new SetupError(
            403,
            "Invalid installation setup key."
        );
    }

    const hash=await bcrypt.hash(value.password,12);
    const client=await db.connect();

    try {
        await client.query("BEGIN");

        const state=await client.query(`
            SELECT completed
            FROM installation_setup
            WHERE singleton=TRUE
            FOR UPDATE
        `);

        if (state.rowCount!==1) {
            throw new SetupError(
                503,
                "Installation setup unavailable."
            );
        }

        if (state.rows[0].completed) {
            throw new SetupError(
                409,
                "Company registration already completed."
            );
        }

        await client.query(`
            LOCK TABLE users, workspaces
            IN SHARE ROW EXCLUSIVE MODE
        `);

        const existing=await client.query(`
            SELECT
                EXISTS (SELECT 1 FROM users)
                OR EXISTS (SELECT 1 FROM workspaces)
                AS occupied
        `);

        if (existing.rows[0].occupied) {
            throw new SetupError(
                409,
                "Installation already contains accounts."
            );
        }

        const user=await client.query(`
            INSERT INTO users (
                email,
                password_hash,
                display_name,
                username
            )
            VALUES ($1,$2,$3,$3)
            RETURNING id
        `,[
            value.email.toLowerCase(),
            hash,
            value.username
        ]);

        const workspace=await client.query(`
            INSERT INTO workspaces(name,slug)
            VALUES ($1,'directdrop')
            RETURNING id
        `,[value.companyName]);

        const userId=user.rows[0].id;
        const workspaceId=workspace.rows[0].id;

        await client.query(`
            INSERT INTO workspace_members(
                workspace_id,user_id,role
            )
            VALUES ($1,$2,'owner')
        `,[workspaceId,userId]);

        await client.query(`
            UPDATE installation_setup
            SET completed=TRUE,
                completed_at=NOW()
            WHERE singleton=TRUE
        `);

        await client.query(`
            INSERT INTO audit_events(
                workspace_id,
                actor_id,
                action,
                outcome
            )
            VALUES (
                $1,$2,
                'installation.setup',
                'success'
            )
        `,[workspaceId,userId]);

        await client.query("COMMIT");

        return {completed:true};

    } catch(error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}