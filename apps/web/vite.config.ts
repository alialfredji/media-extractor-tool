import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: Number(
      process.env.PREVIEW_UI_PORT ?? process.env.VITE_DEV_PORT ?? 5173,
    ),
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
      "/api": `http://127.0.0.1:${process.env.EXTRACTOR_PORT ?? 4310}`,
      "/mcp": `http://127.0.0.1:${process.env.EXTRACTOR_PORT ?? 4310}`,
    },
    fs: { allow: ["../.."] },
  },
});
