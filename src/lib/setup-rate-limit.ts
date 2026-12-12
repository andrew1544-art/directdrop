import { db } from "@/lib/db";

/**
 * Rate-limit check for POST /api/setup.
 *
 * Auto-seeds the singleton row if it does not exist (fixes a bug where a
 * truncated/missing row made every setup attempt return 429 forever).
 *
 * The behaviour is:
 *  - row missing               -> INSERT with attempts=1, window_started_at=NOW() -> allow
 *  - row present, under limit  -> UPDATE attempts+1                                -> allow
 *  - row present, at/over lim. -> DO UPDATE ... WHERE (false) -> no row returned   -> deny
 *  - row present, window stale -> UPDATE to attempts=1, window_started_at=NOW()    -> allow
 */
export async function allowSetupAttempt(): Promise<boolean> {
    const result = await db.query(`
        INSERT INTO installation_setup_attempts (singleton, attempts, window_started_at)
        VALUES (TRUE, 1, NOW())
        ON CONFLICT (singleton) DO UPDATE
          SET attempts = CASE
                WHEN installation_setup_attempts.window_started_at <=
                     NOW() - INTERVAL '15 minutes'
                THEN 1
                ELSE installation_setup_attempts.attempts + 1
              END,
              window_started_at = CASE
                WHEN installation_setup_attempts.window_started_at <=
                     NOW() - INTERVAL '15 minutes'
                THEN NOW()
                ELSE installation_setup_attempts.window_started_at
              END
          WHERE installation_setup_attempts.attempts < 10
             OR installation_setup_attempts.window_started_at <=
                NOW() - INTERVAL '15 minutes'
        RETURNING attempts
    `);

    return result.rowCount === 1;
}
