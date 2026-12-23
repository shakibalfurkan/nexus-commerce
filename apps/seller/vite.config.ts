import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { z } from "zod";

const envSchema = z.object({
  VITE_GATEWAY_URL: z.url().default("http://localhost:8080"),
});

export default defineConfig(({ mode }) => {
  const env = envSchema.parse(loadEnv(mode, process.cwd(), "VITE_"));

  return {
    plugins: [react()],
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
              // Forward browser Origin, Cookie, X-Client-Type and X-Request-ID unchanged.
              for (const header of [
                "origin",
                "cookie",
                "x-client-type",
                "x-request-id",
              ]) {
                const value = req.headers[header];
                if (value !== undefined) {
                  proxyReq.setHeader(header, value);
                }
              }
            });
          },
        },
      },
    },
  };
});
