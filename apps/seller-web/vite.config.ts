import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import { z } from "zod";
import {
  normalizeClientIp,
  signClientIpHeaders,
} from "@nexus/auth-client/server";

const serverEnvSchema = z.object({
  VITE_GATEWAY_URL: z.url().default("http://localhost:8080"),
  CLIENT_IP_HMAC_SECRET: z.string().default(""),
});

const TRUSTED_IP_HEADERS = [
  "x-nexus-client-ip",
  "x-nexus-client-ip-timestamp",
  "x-nexus-client-ip-signature",
  "x-forwarded-for",
  "x-real-ip",
  "x-vercel-forwarded-for",
] as const;

export default defineConfig(({ mode }) => {
  // Prefix "" reads server-only secrets too; none of these are exposed to the
  // browser bundle (only VITE_* values are injected by Vite).
  const env = serverEnvSchema.parse(loadEnv(mode, process.cwd(), ""));

  return {
    plugins: [
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
    ],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      host: "::",
      port: 5173,
      strictPort: true,
      proxy: {
        "/api": {
          target: env.VITE_GATEWAY_URL,
          changeOrigin: false,
          rewrite: (path) => path.replace(/^\/api/, ""),
          configure(proxy) {
            proxy.on("proxyReq", (proxyReq, req) => {
              for (const header of TRUSTED_IP_HEADERS) {
                proxyReq.removeHeader(header);
              }
              // Forward browser Origin, Cookie, Sec-Fetch-Site and request id
              // unchanged. X-Client-Type is always set by the proxy, never
              // taken from an untrusted browser override.
              for (const header of [
                "origin",
                "cookie",
                "sec-fetch-site",
                "x-request-id",
                "referer",
              ]) {
                const value = req.headers[header];
                if (value !== undefined) {
                  proxyReq.setHeader(header, value);
                }
              }
              proxyReq.setHeader("x-client-type", "seller-web");

              const clientIp = normalizeClientIp(req.socket.remoteAddress);
              if (clientIp && env.CLIENT_IP_HMAC_SECRET) {
                for (const [name, value] of Object.entries(
                  signClientIpHeaders(clientIp, env.CLIENT_IP_HMAC_SECRET),
                )) {
                  proxyReq.setHeader(name, value);
                }
              }
            });
          },
        },
      },
    },
  };
});
