import { casinoApi } from './operator/spyApi';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-neon-tables',
      configureServer(server) {
        server.middlewares.use(casinoApi());
      },
      configurePreviewServer(server) {
        server.middlewares.use(casinoApi());
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    fs: {
      strict: true,
      // Setting deny replaces Vite's defaults, so certificates are listed again here.
      deny: [
        '.env',
        '.env*',
        '*.{crt,pem,key}',
        '**/.convex/**',
        '**/.git/**',
        '**/.private/**',
        '**/operator/**',
        '**/output/**',
      ],
    },
  },
  preview: { host: '127.0.0.1' },
});
