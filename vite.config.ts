import { moveApi } from './operator/hedraMoveApi';
import { casinoApi } from './operator/spyApi';
import { sandboxApi } from './operator/heistSandboxApi';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type PreviewServer, type ViteDevServer } from 'vite';
import { serverOptions, startServerMonitor } from './operator/sentryServer';

async function setupTables(server: ViteDevServer | PreviewServer) {
  if (process.env.VITEST) return;
  const { envDir, mode } = server.config;
  const env = loadEnv(mode, envDir, ['SENTRY_', 'VITE_SENTRY_DSN', 'VITE_HEDRA_LIVE']);
  const options = serverOptions(env, mode);
  const monitor = await startServerMonitor(options).catch(() => undefined);
  if ((env.SENTRY_DSN || env.VITE_SENTRY_DSN) && !monitor) {
    server.config.logger.warn('AI Casino live telemetry unavailable. Check SENTRY_DSN.');
  }
  if (monitor) server.httpServer?.once('close', () => void monitor.close());
  const allowHedra = process.env.CASINO_HEDRA_LIVE === '1' || env.VITE_HEDRA_LIVE === '1';
  const sandbox = sandboxApi();
  server.httpServer?.once('close', sandbox.close);
  server.middlewares.use(sandbox.handle);
  server.middlewares.use(moveApi(allowHedra));
  server.middlewares.use(casinoApi(monitor, allowHedra));
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-casino-tables',
      configureServer: setupTables,
      configurePreviewServer: setupTables,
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
