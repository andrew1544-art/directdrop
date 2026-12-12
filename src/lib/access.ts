import { auth } from "@/auth";
import { db } from "@/lib/db";

export async function currentUser() {
    const session = await auth();

    if (!session?.user?.id) return null;

    const result = await db.query(
        `SELECT id,email,display_name
         FROM users
         WHERE id=$1 AND disabled=FALSE`,
        [session.user.id]
    );

    return result.rows[0] ?? null;
}

export async function workspaceAccess(workspaceId: string) {
    const user = await currentUser();

    if (!user) return null;

    const result = await db.query(
        `SELECT w.id,w.name,w.slug,m.role
         FROM workspaces w
         JOIN workspace_members m ON m.workspace_id=w.id
         WHERE w.id=$1 AND m.user_id=$2`,
        [workspaceId, user.id]
    );

    return result.rows[0] ?? null;
}

export async function listWorkspaces(userId: string) {
    const user = await currentUser();

    if (!user || user.id !== userId) {
        return [];
    }

    const result = await db.query(
        `SELECT w.id,w.name,w.slug,m.role
         FROM workspaces w
         JOIN workspace_members m ON m.workspace_id=w.id
         WHERE m.user_id=$1
         ORDER BY w.created_at`,
        [userId]
    );

    return result.rows;
}