import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Parity with the old vercel.json static headers.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [{ key: "X-Content-Type-Options", value: "nosniff" }],
      },
      {
        // The splash seraph + media are content-hashed by their ?v= query, so
        // pin them in the browser/CDN cache — repeat visits never refetch.
        source: "/media/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  // The App Router doesn't serve public/index.html at "/" on its own —
  // this rewrite restores the static workbench as the root page.
  async rewrites() {
    return [{ source: "/", destination: "/index.html" }];
  },
};

export default nextConfig;
