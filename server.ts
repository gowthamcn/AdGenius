import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/db/database.js';
import { createApiRouter } from './server/routes/api.js';

export async function createAppServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  // Initialize SQLite database on boot
  getDb();

  // CORS configuration for local development and hosted origin
  const allowedOrigin = process.env.FRONTEND_ORIGIN || process.env.APP_URL || 'http://localhost:3000';
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && (origin === allowedOrigin || origin.startsWith('http://localhost:'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    return next();
  });

  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));

  app.use('/api', createApiRouter());

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        return next();
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        return res.sendFile(indexPath);
      }
      return res.status(404).send('Build output not found. Run npm run build first.');
    });
  }

  return { app, port };
}

const isMainModule =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isMainModule) {
  createAppServer()
    .then(({ app, port }) => {
      app.listen(port, '0.0.0.0', () => {
        console.log(`MeetMind AI server running at http://0.0.0.0:${port}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start MeetMind AI server:', err);
      process.exit(1);
    });
}
