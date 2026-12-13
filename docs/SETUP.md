```powershell

cd C:\\dev\\directdrop

New-Item -ItemType Directory -Force -Path docs | Out-Null



@'

\# DirectDrop — Self-Host Setup Guide



\## 1. What DirectDrop is



Self-hosted "two-file download page" SaaS. A customer uploads an \*\*EXE\*\* (loader) + \*\*DLL\*\* (payload). Recipients get a themed public landing page (`/d/\[id]`), click \*\*Download both files\*\*, and the browser downloads the EXE first, then the DLL \~900 ms later (browser-safe two-download pattern).



\*\*Stack:\*\* Next.js 16 (Turbopack, App Router, `cacheComponents: true`) · React 19 · TypeScript 5 · NextAuth v5 beta · Postgres 16 · S3-compatible storage (MinIO locally, Cloudflare R2 in prod) · ClamAV · Drizzle ORM · Vitest · Playwright · Tailwind 4 · Vercel.



\## 2. Prerequisites



\- Node 22+

\- Docker (for Postgres, MinIO, ClamAV locally)

\- PowerShell 5.1 (Windows) or bash (Linux/macOS)

\- Accounts: Vercel, Cloudflare (R2), Neon (Postgres) — or self-host Postgres



\## 3. Local first run



```bash

git clone https://github.com/andrew1544-art/directdrop

cd directdrop

npm install

docker compose up -d

\# Postgres on host port 56000, MinIO on 19500, ClamAV on 19310

cp .env.example .env.local

```



Minimum `.env.local`:



```ini

DATABASE\_URL=postgresql://directdrop:directdrop@127.0.0.1:56000/directdrop

AUTH\_SECRET=<openssl rand -hex 32>

AUTH\_URL=http://localhost:3000

APP\_URL=http://localhost:3000

MAX\_UPLOAD\_BYTES=104857600



S3\_ENDPOINT=http://127.0.0.1:19500

S3\_REGION=us-east-1

S3\_ACCESS\_KEY\_ID=directdrop

S3\_SECRET\_ACCESS\_KEY=<minio root password>

S3\_BUCKET=directdrop-private

S3\_FORCE\_PATH\_STYLE=true



CLAMAV\_HOST=127.0.0.1

CLAMAV\_PORT=19310

CLAMAV\_TIMEOUT\_MS=60000

```



Then: `npx drizzle-kit migrate` · `npm run dev` · open `http://localhost:3000/signup` (first-run self-serve, no setup key).



Gates before every commit: `npx tsc --noEmit` · `npm test` · `npm run build` — all must exit 0.



\## 4. Production deployment (Vercel + Neon + Cloudflare R2)



\### 4.1 Database — Neon

Create a Neon project, copy the pooled connection string (`postgresql://…?sslmode=require`), run `DATABASE\_URL=<neon-url> npx drizzle-kit migrate`.



\### 4.2 Object storage — Cloudflare R2

1\. Cloudflare dashboard -> R2 -> Create bucket (e.g. `directdrop-artifacts`).

2\. Manage R2 API Tokens -> Create API token: Permissions = Object Read \& Write, Bucket = `directdrop-artifacts` (or All buckets). \*\*Copy both Access Key ID and Secret Access Key immediately — Cloudflare shows the secret once.\*\*

3\. Note the endpoint: `https://<account-id>.r2.cloudflarestorage.com`



\### 4.3 Vercel project

Import the repo. Set these \*\*Production\*\* env vars (all marked Secret):



```ini

DATABASE\_URL=<neon-pooled-url>

AUTH\_SECRET=<same as local>

AUTH\_URL=https://<your-app>.vercel.app

APP\_URL=https://<your-app>.vercel.app

MAX\_UPLOAD\_BYTES=104857600



S3\_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com

S3\_REGION=auto

S3\_ACCESS\_KEY\_ID=<from R2 token>

S3\_SECRET\_ACCESS\_KEY=<from R2 token>

S3\_BUCKET=directdrop-artifacts

S3\_FORCE\_PATH\_STYLE=true



HOSTED\_SCANNING\_DISABLED=true

```



Deploy: `vercel --prod --yes`.



\### 4.4 R2 bucket CORS (required for browser PUT)

R2 dashboard -> bucket -> Settings -> CORS policy:



```json

\[

&#x20; {

&#x20;   "AllowedOrigins": \["https://<your-app>.vercel.app"],

&#x20;   "AllowedMethods": \["PUT", "GET", "HEAD"],

&#x20;   "AllowedHeaders": \["\*"],

&#x20;   "ExposeHeaders": \["ETag"],

&#x20;   "MaxAgeSeconds": 3600

&#x20; }

]

```



R2 omits CORS headers on error responses. A browser `CORS Missing Allow Origin` on a PUT is almost always the signature failing (400/403), not a CORS misconfig.



\## 5. Gotchas we hit — read this before debugging



\### 5.1 Next.js 16 `cacheComponents: true` + `params` = build error

Symptom: `Route "/d/\[id]": Next.js encountered uncached or runtime data during prerendering.`

Fix: wrap data access in `<Suspense>` and call `await connection()` inside that component. Never use `export const dynamic = "force-dynamic"` — Next 16 rejects it.



```tsx

import { Suspense } from "react";

import { connection } from "next/server";



async function Content({ params }) {

&#x20; await connection();

&#x20; const { id } = await params;

}



export default function Page(props) {

&#x20; return <Suspense fallback={<Skeleton />}><Content params={props.params} /></Suspense>;

}

```



\### 5.2 R2 signed PUT — `signQuery: true` is required

Symptom: browser PUT to R2 gets 400 + CORS error. URL has `X-Amz-Expires` but no `X-Amz-Signature`.

Cause: `aws4fetch` defaults to putting the signature in an `Authorization` header, which the browser cannot send cross-origin.

Fix in `src/lib/storage.ts`:



```ts

const aws = new AwsClient({

&#x20; accessKeyId, secretAccessKey, service: "s3", region: "auto",

&#x20; aws: { signQuery: true, allHeaders: true },

});

```



Verification: the browser PUT URL must contain `X-Amz-Signature=...`.



\### 5.3 Vercel serverless cannot reach ClamAV or `127.0.0.1`

Symptom: `finalize` returns 500 with `Error: aborted` on a `TLSSocket`.

Cause: `finalize` was calling `readPrivateObject()` (full GET from R2 into function memory) and `scanBuffer()` (TCP to `CLAMAV\_HOST`). On Vercel, `127.0.0.1` is the function itself.

Fix:

\- `finalize` no longer re-reads the object. It trusts the signed PUT (bytes bound by `allHeaders: true`) + client-computed `sha256` from `bodySchema` + `inspectPrivateObject` HEAD for size.

\- `HOSTED\_SCANNING\_DISABLED=true` in Production -> `scanBuffer` returns `skipped` without opening a socket -> `distributionStatus` maps `skipped + flag` -> `approved`. If the flag is removed, the same row becomes `quarantined` — no silent path.



Never put `127.0.0.1` in `S3\_ENDPOINT` on Vercel.



\### 5.4 Vercel env vars are baked at build time — changing them requires a redeploy

Symptom: you update `S3\_\*` in the dashboard, but the running function still uses the old value.

Cause: Vercel captures env at build.

Fix: after any env change, `vercel --prod --yes` again.



\### 5.5 `vercel env pull` never returns secret values

Symptom: `DATABASE\_URL="\[SENSITIVE]"`, `S3\_ACCESS\_KEY\_ID="\[SENSITIVE]"`.

Cause: Vercel redacts Secret-type env vars from env pull.

Implication: the Vercel dashboard (Settings -> Environment Variables -> Edit) is the only way to read them. The source of truth for credentials is the provider (Cloudflare, Neon), not Vercel.



\### 5.6 The `vercel env add` placeholder trap

Symptom: a script containing `'<REAL\_KEY\_ID>' | vercel env add S3\_ACCESS\_KEY\_ID production` stores the literal string `"<REAL\_KEY\_ID>"`. Nothing errors. Uploads fail with 400 signature mismatch or CORS error.

Fix: fail-fast guard before calling `vercel env add`:



```powershell

$realKey = 'actual-key-here'

if ($realKey -match 'PASTE\_|REPLACE\_|<|>') { throw "placeholder still present" }

if ($realKey.Length -lt 16) { throw "key too short" }

```



Verify by opening the Vercel dashboard and confirming the value's first chars. `vercel env ls` only shows the name, never the value.



\### 5.7 PowerShell `$env` is reserved

Symptom: `$env = vercel env ls production; if ($env -notmatch ...)` throws "not present" even when the var is present.

Cause: `$env` is PowerShell's automatic environment-variable accessor. Assigning a string corrupts it.

Fix: use `$listing`, `$out`, or `$envText`. Never `$env`.



\### 5.8 PowerShell 5.1 filesystem traps

\- `Set-Content "path\\\[id]\\file.ts"` — `\[id]` is a wildcard character class. Use `-LiteralPath` or `\[System.IO.File]::WriteAllText`.

\- `Out-File -Encoding utf8NoBOM` does not exist on PS 5.1 — use `.NET` `UTF8Encoding($false)`.

\- `exit 1` closes the terminal — never use `exit` in gate blocks.

\- Piping `npm test` into `Select-String` can cause `exit: -1` from SIGPIPE — redirect to a file first (`npm test \*> out.log`).



\### 5.9 `dotenv` + Vitest env loading

`vitest.config.mts` loads `.env.local` with `override: true` and `vitest.setup.ts` reads it into `process.env` manually. Do not touch this. Do not add `poolOptions` — vitest 5.1.2 types reject it and break `tsc`.



\### 5.10 `Error: aborted` on a `TLSSocket` = outgoing HTTPS died mid-request

Not ClamAV (net.Socket, no TLS). Not Postgres (pg, different error shape). It is an outgoing HTTPS request — usually the AWS SDK or `aws4fetch`. On Vercel, common cause is the function returning before a keep-alive socket drains, or full-object buffering. Fix: do not read the whole object back; use a signed URL instead.



\### 5.11 `Unsupported state or unable to authenticate data` = wrong AUTH\_SECRET

`secret-box.ts` uses AES-256-GCM with `scryptSync(AUTH\_SECRET, "directdrop.secret-box.v1", 32)`. If `AUTH\_SECRET` rotates, previously sealed `s3\_\*\_enc` values cannot be unsealed. The error is the GCM auth-tag check failing — cryptographically conclusive, no recovery. Re-enter storage credentials in the dashboard after any `AUTH\_SECRET` rotation.



\## 6. Verified working configuration (session that closed the upload arc)



```

Commit: bf18f35  fix(finalize): drop full-object read; trust signed PUT + client sha256

Deployment: directdrop-cx99f9mnw

Alias: https://directdrop-three.vercel.app



Env (Vercel Production):

&#x20; S3\_ENDPOINT           = https://<account-id>.r2.cloudflarestorage.com

&#x20; S3\_REGION             = auto

&#x20; S3\_ACCESS\_KEY\_ID      = <real R2 key id>

&#x20; S3\_SECRET\_ACCESS\_KEY  = <real R2 secret>

&#x20; S3\_BUCKET             = directdrop-artifacts

&#x20; S3\_FORCE\_PATH\_STYLE   = true

&#x20; HOSTED\_SCANNING\_DISABLED = true



Tested: single upload PASS, pair upload (EXE + DLL) PASS,

&#x20;       distribution=approved, scan=Skipped (demo mode)

```



\## 7. What is still open



| Item | Why it matters | Where |

|---|---|---|

| `/api/artifacts/verify` returns "Integrity: unavailable" | Re-hash path likely does the same full-object GET that finalize used to do — needs the same fix | `src/app/api/artifacts/verify/route.ts` |

| Password-mode shares render the landing page anyway | Security bug: `/d/\[id]` with `access\_mode='password'` serves content without an unlock step | `src/lib/public-shares.ts` + `/d/\[id]/page.tsx` |

| Public download buffers through the function | Files >4.5 MB fail on Vercel (serverless response limit). Fix: signed GET URL from R2, 302 redirect | `/api/public/shares/\[id]/download` |

| No rate limit on public routes | Abuse vector | `src/lib/setup-rate-limit.ts` as template |

| No CSP on `/d/\[id]` | Missing security header | `next.config.ts` `headers()` |

| Playwright E2E not written | The 6-step arc (signup -> upload -> share -> download) not automated | `tests/e2e/` |

| `NEON\_AUTH\_\*` env vars unused | NextAuth v5, not Neon Auth | Vercel dashboard cleanup |



Recommended next: Playwright E2E, then verify endpoint fix, then password-mode unlock, then signed-URL downloads.



\## 8. Rotate secrets after this session



Two secrets were pasted into chat during this session and should be rotated:

\- Neon `DATABASE\_URL` password — Neon dashboard -> Roles -> `neondb\_owner` -> Reset password

\- R2 API token — Cloudflare R2 -> Manage R2 API Tokens -> rotate or recreate, update Vercel `S3\_\*`, redeploy



`AUTH\_SECRET` was NOT pasted into chat — no rotation needed unless you also re-enter storage credentials (rotating `AUTH\_SECRET` breaks the sealed `s3\_\*\_enc` row in Neon).

'@ | Out-File -FilePath docs\\SETUP.md -Encoding utf8



\# Strip BOM (Turbopack and JSON readers care; .md readers don't, but consistent)

$p = Join-Path (Get-Location) 'docs\\SETUP.md'

$raw = \[System.IO.File]::ReadAllText($p)

\[System.IO.File]::WriteAllText($p, $raw, (New-Object System.Text.UTF8Encoding($false)))



git add docs\\SETUP.md

git diff --cached --stat

git commit -m "docs: setup guide + production gotchas from the upload-arc session"

git push origin main

Write-Host "push exit: $LASTEXITCODE"

```

