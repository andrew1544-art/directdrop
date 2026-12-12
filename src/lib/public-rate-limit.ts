/**
 * In-memory rate limiter for public routes.
 *
 * Per-process (not shared across serverless instances). Good enough for a
 * single Node process and for Vercel's cold-start behaviour; a distributed
 * limiter (Redis/Upstash) is a later upgrade. Bucket key = `${bucket}:${ip}`,
 * fixed 60-second window, 60 requests per window.
 *
 * Deliberately NOT backed by Postgres: these routes are anonymous and must
 * never let a flood of requests churn the DB. A Map is the right tool.
 */
const WINDOW_MS = 60_000;
const LIMIT = 60;

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

let sweeper: ReturnType<typeof setInterval> | null = null;

function ensureSweeper() {
    if (sweeper) return;
    sweeper = setInterval(() => {
        const now = Date.now();
        for (const [key, bucket] of buckets) {
            if (bucket.resetAt <= now) buckets.delete(key);
        }
    }, WINDOW_MS);
    // Do not keep the Node event loop alive in tests.
    if (typeof sweeper === "object" && sweeper && "unref" in sweeper) {
        (sweeper as { unref: () => void }).unref();
    }
}

export function clientIp(request: Request): string {
    const fwd = request.headers.get("x-forwarded-for");
    if (fwd) return fwd.split(",")[0].trim();
    const real = request.headers.get("x-real-ip");
    if (real) return real.trim();
    return "unknown";
}

export type RateLimitResult = {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
};

export function allowPublicRequest(
    ip: string,
    bucketName: string
): RateLimitResult {
    ensureSweeper();
    const now = Date.now();
    const key = `${bucketName}:${ip}`;
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
        buckets.set(key, { count: 1, resetAt: now + WINDOW_MS });
        return { allowed: true, remaining: LIMIT - 1, retryAfterSeconds: 0 };
    }

    if (existing.count >= LIMIT) {
        return {
            allowed: false,
            remaining: 0,
            retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
        };
    }

    existing.count += 1;
    return { allowed: true, remaining: LIMIT - existing.count, retryAfterSeconds: 0 };
}

export function rateLimitedResponse(retryAfterSeconds: number) {
    return new Response(
        JSON.stringify({ error: "Too many requests. Try again shortly." }),
        {
            status: 429,
            headers: {
                "Content-Type": "application/json",
                "Retry-After": String(retryAfterSeconds),
                "Cache-Control": "private, no-store",
            },
        }
    );
}