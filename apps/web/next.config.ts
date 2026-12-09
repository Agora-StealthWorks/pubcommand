import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // ChartBuilder exports: pdfkit reads its font data from disk and subset-font loads a wasm file, so neither can be bundled.
  // playwright-core (agents' screenshot_page) drives a Chromium binary and must not be bundled either.
  serverExternalPackages: ["mammoth", "@resvg/resvg-js", "pdfkit", "svg-to-pdfkit", "subset-font", "playwright-core"],
  experimental: {
    // Promo PDFs and Word files are often 10-50 MB.
    serverActions: { bodySizeLimit: "60mb" },
    // The middleware buffers request bodies and cuts them at 10 MB by default,
    // which truncates large uploads (promo files, Brain vault zips) before the action sees them.
    middlewareClientMaxBodySize: "60mb",
    // Live Rooms (/live on organization hosts) is a middleware rewrite to Webinar Rooms, which Next
    // proxies with a 30 s idle timeout by default. The room's live updates are a Server-Sent Events
    // stream that pings every 25 s, so give it more room: 2 minutes without a byte.
    proxyTimeout: 120_000,
  },
  transpilePackages: [
    "@pubcommand/ai",
    "@pubcommand/auth",
    "@pubcommand/core",
    "@pubcommand/db",
    "@pubcommand/market",
    "@pubcommand/modules",
    "@pubcommand/ui",
  ],
};

export default nextConfig;
