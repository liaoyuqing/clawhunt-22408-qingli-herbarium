import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

declare const process: { env: Record<string, string | undefined> };

const proxyTarget = process.env.QL_API_PROXY;
const proxy = proxyTarget ? { "/api": { target: proxyTarget, changeOrigin: true } } : undefined;

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
