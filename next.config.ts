import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is per-user and rendered at request time, so prerendering (Cache Components)
  // brings little benefit here and would force Suspense around every session read.
  cacheComponents: false,
  poweredByHeader: false,
  // No dev-tools button: in its bottom-left corner it covered the rail's More entry (and showed
  // in screenshots). Build and runtime errors still open the dev overlay.
  devIndicators: false,
  // Forward only browser errors to the dev log. Forwarding everything made the dev server
  // see its own log file change and reload open pages in a loop.
  // serverFunctions off: the development server would print each server action's arguments.
  logging: { browserToTerminal: "error", serverFunctions: false },
  experimental: {
    // Request forms carry attachments (max 10 MB per file, 25 MB per submission).
    serverActions: { bodySizeLimit: "26mb" },
    // The same for src/proxy.ts, which runs in front of the pages: its own limit is 10 MB, and what is
    // beyond it was cut off, so the form failed on an error page and the text typed was lost.
    proxyClientMaxBodySize: "26mb",
    // The dev MCP endpoint writes every request to .next/dev/logs; on this machine the file
    // watcher reacts to that file and reloads open pages in a loop. We do not use it.
    mcpServer: false,
  },
  // Attachments are read from a runtime-configured folder; never trace uploads into the build.
  outputFileTracingExcludes: { "*": ["./storage/**"] },
  turbopack: {
    ignoreIssue: [{ path: "**/src/lib/storage.ts", title: /Dynamic filesystem access/ }],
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
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // The microphone is for the desk's own pages only: voice typing in a reply (Phase 445).
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
        ],
      },
      // SEC-27: the password page never names itself to anything it loads. Later entries win.
      { source: "/reset-password", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
};

export default nextConfig;
