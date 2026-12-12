import { NextResponse } from "next/server";
import { companySetupStatus } from "@/lib/company-setup";
import { allowSetupAttempt } from "@/lib/setup-rate-limit";
import {
    SETUP_COOKIE,
    SETUP_SESSION_SECONDS,
    verifySetupCredential,
    createSetupSession
} from "@/lib/setup-session";

function reply(status: number, body: unknown) {
    return NextResponse.json(body, {
        status,
        headers: {
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer"
        }
    });
}

export async function POST(request: Request) {
    try {
        const configured = process.env.APP_URL;

        if (!configured) {
            return reply(503, {
                error: "Installation URL unavailable."
            });
        }

        const origin = new URL(configured).origin;

        if (request.headers.get("origin") !== origin) {
            return reply(403, {
                error: "Invalid request origin."
            });
        }

        const state = await companySetupStatus();

        if (state.completed) {
            return reply(409, {
                error: "Company registration already completed."
            });
        }

        if (
            request.headers.get("content-type")
                ?.split(";")[0].trim().toLowerCase()
                !== "application/json"
        ) {
            return reply(415, {
                error: "JSON request required."
            });
        }

        if (!request.body) {
            return reply(400, {
                error: "Authorization required."
            });
        }

        const reader = request.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;

        try {
            while (true) {
                const { done, value } = await reader.read();

                if (done) break;

                total += value.byteLength;

                if (total > 1024) {
                    await reader.cancel();

                    return reply(413, {
                        error: "Request too large."
                    });
                }

                chunks.push(value);
            }
        } finally {
            reader.releaseLock();
        }

        let input: unknown;

        try {
            input = JSON.parse(
                new TextDecoder("utf-8", {
                    fatal: true
                }).decode(Buffer.concat(chunks))
            );
        } catch {
            return reply(400, {
                error: "Invalid authorization request."
            });
        }

        if (!(await allowSetupAttempt())) {
            const response = reply(429, {
                error: "Too many setup attempts."
            });

            response.headers.set("Retry-After", "900");

            return response;
        }

        if (
            !input ||
            typeof input !== "object" ||
            !("credential" in input) ||
            typeof input.credential !== "string" ||
            !verifySetupCredential(input.credential)
        ) {
            return reply(403, {
                error: "Invalid setup authorization."
            });
        }

        const response = reply(200, {
            authorized: true
        });

        response.cookies.set(
            SETUP_COOKIE,
            createSetupSession(),
            {
                httpOnly: true,
                secure: new URL(configured).protocol === "https:",
                sameSite: "strict",
                path: "/",
                maxAge: SETUP_SESSION_SECONDS
            }
        );

        return response;

    } catch {
        return reply(503, {
            error: "Setup authorization unavailable."
        });
    }
}