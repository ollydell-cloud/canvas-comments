import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const serverPort = process.env.SERVER_PORT ?? "3001";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/ws": { target: `ws://localhost:${serverPort}`, ws: true },
      "/api": `http://localhost:${serverPort}`,
      "/healthz": `http://localhost:${serverPort}`,
      "/auth": `http://localhost:${serverPort}`,
      "/thumbnails": `http://localhost:${serverPort}`,
      "/docs": `http://localhost:${serverPort}`,
    },
  },
});
