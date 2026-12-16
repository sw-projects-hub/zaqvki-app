import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  images: {
    // Next's image optimizer refuses to fetch from loopback/private IPs as an
    // SSRF guard, which blocks it from ever reaching our local Supabase
    // Storage at 127.0.0.1 -- no remotePatterns entry can override that.
    // Storage already serves reasonably-sized files, so skip optimization.
    unoptimized: true,
    remotePatterns: [
      { protocol: "http", hostname: "127.0.0.1", port: "54321", pathname: "/storage/v1/object/public/**" },
      { protocol: "http", hostname: "localhost", port: "54321", pathname: "/storage/v1/object/public/**" },
    ],
  },
};

export default nextConfig;
