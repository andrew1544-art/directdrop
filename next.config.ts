import type { NextConfig } from "next";

const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const nextConfig: NextConfig = {
  // mjml pulls in a fat CJS tree (mjml-cli, mjml-migrate, babel-runtime) with
  // dynamic require()s that Turbopack cannot bundle. Leave it as a runtime
  // Node require() — same reason cheerio is external (both server-only).
  serverExternalPackages: ["mjml", "cheerio"],
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        // Public landing page. Next.js emits inline bootstrap scripts that
        // require 'unsafe-inline' in script-src. TODO: replace with nonce-based
        // CSP via middleware (see docs/SETUP.md).
        source: "/d/:id*",
        headers: [
          { key: "Content-Security-Policy", value: CSP },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;