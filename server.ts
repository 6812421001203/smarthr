import express from 'express';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

let sharedState: unknown = null;
let stateVersion = 0;

async function startServer() {
  const app = express();

  app.use(express.json({limit: '5mb'}));

  // Cross-device shared state sync endpoint matching SmartHR Manager server.js
  app.get('/api/shared-state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({version: stateVersion, data: sharedState});
  });

  app.post('/api/shared-state', (req, res) => {
    const parsed = req.body as {initOnly?: boolean; data?: unknown} | undefined;
    if (parsed && parsed.data) {
      if (!parsed.initOnly || sharedState === null) {
        sharedState = parsed.data;
        stateVersion += 1;
      }
    }
    res.json({ok: true, version: stateVersion});
  });

  if (process.env.NODE_ENV !== 'production') {
    app.use('/css', express.static(path.resolve(__dirname, 'css')));
    app.use('/js', express.static(path.resolve(__dirname, 'js')));
    const vite = await createViteServer({
      server: {middlewareMode: true},
      appType: 'mpa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`SmartHR Manager server running at http://${HOST}:${PORT}`);
  });
}

startServer();
