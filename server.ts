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

interface ApplicantRecord {
  id: string;
  jobId?: string;
  jobTitle?: string;
  department?: string;
  fullName: string;
  phone?: string;
  email?: string;
  experienceYears?: number;
  education?: string;
  intro?: string;
  appliedAt?: string;
  stage?: string;
  stageType?: string;
}

interface JobPositionRecord {
  id: string;
  applicants: number;
  stages?: {
    applied?: number;
    screening?: number;
    interview?: number;
    offer?: number;
    hired?: number;
  };
}

interface SharedStatePayload {
  applicants?: ApplicantRecord[];
  jobPositions?: JobPositionRecord[];
  notifications?: Array<{id: string; [key: string]: unknown}>;
  [key: string]: unknown;
}

let sharedState: SharedStatePayload | null = null;
let stateVersion = 0;

function loadPersistedState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as {version?: number; data?: SharedStatePayload};
      if (parsed && parsed.data && typeof parsed.data === 'object') {
        sharedState = parsed.data;
        stateVersion = typeof parsed.version === 'number' && parsed.version > 0 ? parsed.version : 1;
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
      JSON.stringify({version: stateVersion, data: sharedState}),
      'utf8',
    );
    fs.renameSync(tmpFile, STATE_FILE);
  } catch (err) {
    console.error('Failed to persist state:', err);
  }
}

function mergeApplicantsById(
  incomingList: ApplicantRecord[] | undefined,
  existingList: ApplicantRecord[] | undefined,
): ApplicantRecord[] {
  const result: ApplicantRecord[] = [];
  const seen = new Set<string>();
  const addItems = (list?: ApplicantRecord[]) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      result.push(item);
    }
  };
  addItems(incomingList);
  addItems(existingList);
  return result;
}

loadPersistedState();

async function startServer() {
  const app = express();

  app.use(express.json({limit: '10mb'}));

  // Cross-device shared state sync endpoint with atomic file persistence
  app.get('/api/shared-state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({version: stateVersion, data: sharedState});
  });

  app.post('/api/shared-state', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = req.body as {
      initOnly?: boolean;
      data?: SharedStatePayload;
    } | undefined;
    if (parsed && parsed.data && typeof parsed.data === 'object') {
      if (!parsed.initOnly || sharedState === null) {
        const mergedApplicants = mergeApplicantsById(parsed.data.applicants, sharedState?.applicants);
        sharedState = {
          ...parsed.data,
          applicants: mergedApplicants,
        };
        stateVersion += 1;
        savePersistedState();
      }
    }
    res.json({ok: true, version: stateVersion, data: sharedState});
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
