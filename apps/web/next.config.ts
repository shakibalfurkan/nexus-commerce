import type { NextConfig } from "next";
import { env } from "./env";

const nextConfig: NextConfig = {
  transpilePackages: ["@nexus/ui", "@nexus/api-client"],
  agentRules: false,
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${env.GATEWAY_URL}/:path*` }];
  },
};

export default nextConfig;
