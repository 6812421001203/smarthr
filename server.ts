import express from 'express';
import fs from 'fs';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const DATA_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.join(DATA_DIR, 'shared-state.json');

let sharedState: unknown = null;
let stateVersion = 0;
let stateUpdatedAt = 0;

function loadPersistedState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as {version?: number; updatedAt?: number; data?: unknown};
      if (parsed && parsed.data) {
        sharedState = parsed.data;
        stateVersion = typeof parsed.version === 'number' ? parsed.version : 1;
        stateUpdatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();
      }
    }
  } catch (err) {
    console.error('Failed to load persisted state:', err);
  }
}

function savePersistedState() {
  try {
    fs.mkdirSync(DATA_DIR, {recursive: true});
    const tmpFile = `${STATE_FILE}.tmp`;
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({version: stateVersion, updatedAt: stateUpdatedAt, data: sharedState}),
      'utf8',
    );
    fs.renameSync(tmpFile, STATE_FILE);
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

loadPersistedState();

async function startServer() {
  const app = express();

  app.use(express.json({limit: '10mb'}));

  // Cross-device shared state sync endpoint with atomic file persistence
  app.get('/api/shared-state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({version: stateVersion, updatedAt: stateUpdatedAt, data: sharedState});
  });

  app.post('/api/shared-state', (req, res) => {
    const parsed = req.body as {
      initOnly?: boolean;
      version?: number;
      updatedAt?: number;
      data?: unknown;
    } | undefined;
    if (parsed && parsed.data) {
      const incomingTs = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();
      if (!parsed.initOnly || sharedState === null) {
        if (sharedState === null || !parsed.initOnly) {
          sharedState = parsed.data;
          stateVersion = Math.max(stateVersion + 1, typeof parsed.version === 'number' ? parsed.version : 1);
          stateUpdatedAt = Math.max(stateUpdatedAt, incomingTs);
          savePersistedState();
        }
      }
    }
    res.json({ok: true, version: stateVersion, updatedAt: stateUpdatedAt});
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
