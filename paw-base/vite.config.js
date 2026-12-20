import { defineConfig } from "vite";
export default defineConfig({
  base: "./",
  server: {
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: {
      "/socket.io": { target: "http://127.0.0.1:4100", ws: true },
      "/api": "http://127.0.0.1:4100",
    },
  },
  build: { outDir: "dist" },
});
