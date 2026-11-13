import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const apiOrigin = process.env.PREVIEW_PUBLIC_HOST
  ? `http://127.0.0.1:${process.env.EXTRACTOR_PORT ?? 4310}`
  : (process.env.EXTRACTOR_DEV_API_ORIGIN ??
    `http://127.0.0.1:${process.env.EXTRACTOR_PORT ?? 4310}`);
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PREVIEW_UI_PORT ?? 5173),
    allowedHosts: process.env.PREVIEW_PUBLIC_HOST
      ? [process.env.PREVIEW_PUBLIC_HOST]
      : [],
    hmr: process.env.PREVIEW_PUBLIC_HOST
      ? {
          host: process.env.PREVIEW_PUBLIC_HOST,
          protocol: "wss",
          clientPort: 443,
        }
      : undefined,
    strictPort: true,
    proxy: {
      "/api": apiOrigin,
      "/mcp": apiOrigin,
    },
    fs: { allow: ["../.."] },
  },
});
