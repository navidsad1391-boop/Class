import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const isPages = process.env.VITE_STATIC_MODE === 'true';

export default defineConfig({
  base: isPages ? './' : '/',
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'navidclass-client-html-dev',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (req.url === '/' || req.url === '/index.html') {
            req.url = '/client.html';
          }
          next();
        });
      },
    },
  ],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://127.0.0.1:4000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: isPages ? '.pages-tmp' : 'dist',
    assetsDir: isPages ? 'pages-assets' : 'assets',
    sourcemap: false,
    rollupOptions: {
      input: path.resolve(process.cwd(), 'client.html'),
    },
  },
});
