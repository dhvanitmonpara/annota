import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig({
  cacheDir: process.env.E2E_DEV === "1" ? "node_modules/.vite-e2e" : undefined,
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "localhost",
    strictPort: true,
    port: Number(process.env.WEB_PORT || 5173),
    proxy: {
      "/api": {
        target: "http://localhost:" + (process.env.API_PORT || 5174),
        changeOrigin: false,
      },
    },
    fs: {
      deny: [
        "**/.env*",
        "**/*.{crt,pem}",
        "**/.git/**",
        "**/data/**",
        "**/*.sqlite*",
      ],
    },
  },
});
