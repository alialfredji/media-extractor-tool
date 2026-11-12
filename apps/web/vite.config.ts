import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const apiPort = Number(process.env.API_PORT ?? 4310);
if (!Number.isInteger(apiPort) || apiPort < 1024 || apiPort > 65535)
  throw new Error("API_PORT must be a valid local port.");
const apiTarget = `http://127.0.0.1:${apiPort}`;
// The local Vite proxy is same-origin to the browser; send the backend its own
// origin so a reserved UI port can use the backend's strict origin check.
const localProxy = {
  target: apiTarget,
  changeOrigin: true,
  headers: { origin: apiTarget },
};
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: { "/api": localProxy, "/mcp": localProxy },
    fs: { allow: ["../.."] },
  },
});
