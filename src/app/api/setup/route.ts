import { cookies } from "next/headers";
import {
    SETUP_COOKIE,
    verifySetupSession
} from "@/lib/setup-session";

import { allowSetupAttempt } from "@/lib/setup-rate-limit";
import { NextResponse } from "next/server";
import {
    companySetupStatus,
    registerCompany,
    SetupError
} from "@/lib/company-setup";

function reply(status:number,body:unknown) {
    return NextResponse.json(body,{
        status,
        headers:{
            "Cache-Control":"private, no-store",
            "X-Content-Type-Options":"nosniff"
        }
    });
}

export async function GET() {
    try {
        return reply(200,await companySetupStatus());
    } catch {
        return reply(503,{
            error:"Installation setup unavailable."
        });
    }
}

export async function POST(request:Request) {
    try {
        const configured=process.env.APP_URL;

        if (!configured) {
            return reply(503,{
                error:"Installation URL not configured."
            });
        }

        if (
            request.headers.get("origin") !==
            new URL(configured).origin
        ) {
            return reply(403,{
                error:"Invalid request origin."
            });
        }

        const state=await companySetupStatus();

        if (state.completed) {
            return reply(409,{
                error:"Company registration already completed."
            });
        }

        if (
            request.headers.get("content-type")
                ?.split(";")[0].trim().toLowerCase()
            !== "application/json"
        ) {
            return reply(415,{
                error:"JSON request required."
            });
        }

        const limit=8192;
        const length=request.headers.get("content-length");

        if (
            length!==null &&
            (
                !Number.isSafeInteger(Number(length)) ||
                Number(length)<1 ||
                Number(length)>limit
            )
        ) {
            return reply(413,{
                error:"Invalid request size."
            });
        }

        if (!request.body) {
            return reply(400,{
                error:"Registration details required."
            });
        }

        const reader=request.body.getReader();
        const chunks:Uint8Array[]=[];
        let total=0;

        try {
            while (true) {
                const {done,value}=await reader.read();

                if (done) break;

                total+=value.byteLength;

                if (total>limit) {
                    await reader.cancel();

                    return reply(413,{
                        error:"Registration request too large."
                    });
                }

                chunks.push(value);
            }
        } finally {
            reader.releaseLock();
        }

        let input:unknown;

        try {
            const text=new TextDecoder("utf-8",{
                fatal:true
            }).decode(Buffer.concat(chunks));

            input=JSON.parse(text);
        } catch {
            return reply(400,{
                error:"Invalid registration JSON."
            });
        }

        if (!(await allowSetupAttempt())) {
            return NextResponse.json({
                error:"Too many registration attempts. Try again later."
            },{
                status:429,
                headers:{
                    "Cache-Control":"private, no-store",
                    "Retry-After":"900",
                    "X-Content-Type-Options":"nosniff"
                }
            });
        }

        const cookieStore=await cookies();

        if (!verifySetupSession(
            cookieStore.get(SETUP_COOKIE)?.value
        )) {
            return reply(403,{
                error:"Private setup authorization required."
            });
        }

        if (
            !input ||
            typeof input!=="object" ||
            Array.isArray(input) ||
            "setupKey" in input
        ) {
            return reply(400,{
                error:"Invalid registration details."
            });
        }

        const result=await registerCompany({
            ...input,
            setupKey:process.env.COMPANY_SETUP_KEY
        });

        const response=reply(201,result);

        response.cookies.set(SETUP_COOKIE,"",{
            httpOnly:true,
            secure:new URL(configured).protocol==="https:",
            sameSite:"strict",
            path:"/",
            maxAge:0
        });

        return response;

    } catch(error) {
        if (error instanceof SetupError) {
            return reply(error.status,{
                error:error.message
            });
        }

        return reply(503,{
            error:"Company registration unavailable."
        });
    }
}