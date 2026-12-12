import { db } from "@/lib/db";

export async function allowSetupAttempt():Promise<boolean> {
    const result=await db.query(`
        UPDATE installation_setup_attempts
        SET
            attempts=CASE
                WHEN window_started_at <=
                    NOW() - INTERVAL '15 minutes'
                THEN 1
                ELSE attempts + 1
            END,
            window_started_at=CASE
                WHEN window_started_at <=
                    NOW() - INTERVAL '15 minutes'
                THEN NOW()
                ELSE window_started_at
            END
        WHERE singleton=TRUE
          AND (
              attempts < 10
              OR window_started_at <=
                 NOW() - INTERVAL '15 minutes'
          )
        RETURNING attempts
    `);

    return result.rowCount===1;
}