import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApp } from './server/app.ts';

// Load .env and .env.local (matching Vite so GEMINI_API_KEY in .env.local works seamlessly)
dotenv.config({ path: '.env' });
dotenv.config({ path: '.env.local', override: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const { app, config } = createApp();

  if (!config.isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    // extensions: /privacy and /terms serve privacy.html and terms.html (static, no JS needed)
    app.use(
      express.static(distDir, {
        extensions: ['html'],
        setHeaders: (res, filePath) => {
          // The service worker and manifest must always be re-checked so updates reach phones.
          if (/(sw\.js|manifest\.webmanifest)$/.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.info(
      `[Chestlist] Server listening on port ${config.port} | Gemini AI: ${
        config.geminiApiKey ? `ready (${config.geminiPrimaryModel})` : 'not configured (using smart local fallback)'
      }`
    );
    if (config.geminiApiKey) {
      void fetch('https://generativelanguage.googleapis.com/', {
        method: 'HEAD',
        signal: AbortSignal.timeout(3000),
      }).catch(() => {});
    }
  });
}

startServer().catch((err) => {
  console.error('[Chestlist] Failed to start server', err);
  process.exit(1);
});
