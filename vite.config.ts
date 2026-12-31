import { defineConfig } from "vite";
import path from "path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  assetsInclude: ["**/*.svg", "**/*.csv"],
  build: { manifest: "build-manifest.json" },
  server: {
    proxy: {
      "/authorize": { target: "http://127.0.0.1:3000", changeOrigin: false },
      "/oauth": { target: "http://127.0.0.1:3000", changeOrigin: false },
      "/mcp": { target: "http://127.0.0.1:3000", changeOrigin: false },
      "/api": { target: "http://127.0.0.1:3000", changeOrigin: false },
      "/.well-known": { target: "http://127.0.0.1:3000", changeOrigin: false },
    },
  },
});
