import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const noStore = [
  {
    key: "Cache-Control",
    value: "private, no-store, max-age=0, must-revalidate",
  },
];

const privatePaths = [
  "/account/:path*",
  "/verify-email",
  "/become-seller/:path*",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/restore",
  "/checkout/:path*",
  "/shop/new",
  "/api/:path*",
];

const nextConfig: NextConfig = {
  transpilePackages: ["@nexus/ui", "@nexus/api-client", "@nexus/contracts"],
  poweredByHeader: false,
  agentRules: false,
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      ...privatePaths.map((source) => ({ source, headers: noStore })),
    ];
  },
};

export default nextConfig;
