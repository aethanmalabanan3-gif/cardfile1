import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { createApp } from './src/server/app.ts';
import { env } from './src/server/config/env.ts';
import { ensureDatabaseInitialized } from './src/server/database/db.ts';

async function startServer() {
  await ensureDatabaseInitialized();

  const app = createApp();
  const httpServer = http.createServer(app);
  const isProd = env.nodeEnv === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Attach Vite 8 WebSocket transport directly to the primary HTTP server (port 3000)
        // so proxied HTTPS/WSS preview environments never attempt to reach port 24678.
        ws: { server: httpServer } as Record<string, unknown>,
        hmr: hmrDisabled ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(env.port, '0.0.0.0', () => {
    console.log(`CARDMRI Portal server listening on http://0.0.0.0:${env.port}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
