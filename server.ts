import express from 'express';
import crypto from 'crypto';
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
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');

type RoleKey = 'hr' | 'executive' | 'manager' | 'employee';

const VALID_ROLES: Record<RoleKey, string> = {
  employee: 'พนักงาน (Employee)',
  manager: 'หัวหน้างาน (Department Manager)',
  hr: 'ฝ่ายทรัพยากรมนุษย์ (HR Admin)',
  executive: 'ผู้บริหารระดับสูง (Executive)',
};

interface StoredUserAccount {
  id: string;
  empId: string;
  email: string;
  roleKey: RoleKey;
  roleLabel: string;
  fullName: string;
  position: string;
  department: string;
  phone: string;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  status: 'active';
}

interface PublicUserAccount {
  id: string;
  empId: string;
  email: string;
  roleKey: RoleKey;
  roleLabel: string;
  fullName: string;
  position: string;
  department: string;
  phone: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  status: 'active';
}

interface SessionRecord {
  roleKey: RoleKey;
  empId: string;
  email: string;
  createdAt: number;
}

interface ApplicantRecord {
  id: string;
  jobId?: string;
  jobTitle?: string;
  department?: string;
  fullName: string;
  nationalId?: string;
  nationalIdMasked?: string;
  phone?: string;
  email?: string;
  experienceYears?: number;
  education?: string;
  portfolioUrl?: string;
  intro?: string;
  appliedAt?: string;
  stage?: string;
  stageType?: string;
  screening?: {
    result?: string;
    score?: number;
    note?: string;
    screenedBy?: string;
    screenedAt?: string;
  };
  interview?: {
    date?: string;
    time?: string;
    mode?: string;
    location?: string;
    interviewer?: string;
    note?: string;
    scheduledAt?: string;
  };
  hiredEmpId?: string;
  hiredAt?: string;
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
  userAccounts?: PublicUserAccount[];
  [key: string]: unknown;
}

const STAGE_KEY_MAP: Record<string, keyof NonNullable<JobPositionRecord['stages']>> = {
  'สมัครใหม่': 'applied',
  'คัดกรองแล้ว': 'screening',
  'นัดสัมภาษณ์': 'interview',
  'เสนอสัญญา': 'offer',
  'รับเข้าทำงาน': 'hired',
};

let sharedState: SharedStatePayload | null = null;
let stateVersion = 0;
let storedAccounts: StoredUserAccount[] = [];
const sessions = new Map<string, SessionRecord>();

function hashPassword(password: string, existingSalt?: string): {salt: string; hash: string} {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return {salt, hash};
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function toPublicAccount(acc: StoredUserAccount): PublicUserAccount {
  return {
    id: acc.id,
    empId: acc.empId,
    email: acc.email,
    roleKey: acc.roleKey,
    roleLabel: acc.roleLabel,
    fullName: acc.fullName,
    position: acc.position,
    department: acc.department,
    phone: acc.phone,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
    createdBy: acc.createdBy,
    status: acc.status,
  };
}

function createSessionToken(roleKey: RoleKey, empId: string, email: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {roleKey, empId, email, createdAt: Date.now()});
  if (sessions.size > 500) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
  }
  return token;
}

function getSessionFromRequest(req: express.Request): SessionRecord | null {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return sessions.get(token) || null;
}

function loadPersistedAccounts() {
  try {
    if (fs.existsSync(ACCOUNTS_FILE)) {
      const raw = fs.readFileSync(ACCOUNTS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        storedAccounts = parsed.filter(
          (a): a is StoredUserAccount =>
            Boolean(a && typeof a.empId === 'string' && typeof a.email === 'string' && typeof a.passwordHash === 'string' && typeof a.passwordSalt === 'string'),
        );
      }
    }
  } catch (err) {
    console.error('Failed to load persisted accounts:', err);
  }
}

function savePersistedAccounts() {
  try {
    fs.mkdirSync(DATA_DIR, {recursive: true});
    const tmpFile = `${ACCOUNTS_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(storedAccounts, null, 2), 'utf8');
    fs.renameSync(tmpFile, ACCOUNTS_FILE);
  } catch (err) {
    console.error('Failed to persist accounts:', err);
  }
}

function syncPublicAccountsToSharedState() {
  if (sharedState && typeof sharedState === 'object') {
    sharedState.userAccounts = storedAccounts.map(toPublicAccount);
  }
}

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

loadPersistedAccounts();
loadPersistedState();
syncPublicAccountsToSharedState();

async function startServer() {
  const app = express();

  app.use(express.json({limit: '10mb'}));

  // Cross-device shared state sync endpoint with atomic file persistence
  app.get('/api/shared-state', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    syncPublicAccountsToSharedState();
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
          userAccounts: storedAccounts.map(toPublicAccount),
        };
        stateVersion += 1;
        savePersistedState();
      }
    }
    res.json({ok: true, version: stateVersion, data: sharedState});
  });

  const DEMO_ROLE_EMP_MAP: Record<RoleKey, string> = {
    executive: 'EMP-001',
    hr: 'EMP-002',
    manager: 'EMP-003',
    employee: 'EMP-004',
  };

  // Issue in-memory session token for active demo role switching / preview login
  app.post('/api/auth/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as {roleKey?: string; empId?: string; email?: string} | undefined;
    const roleKey = String(body?.roleKey || '').trim() as RoleKey;
    if (!Object.prototype.hasOwnProperty.call(VALID_ROLES, roleKey)) {
      res.status(400).json({ok: false, error: 'Invalid role'});
      return;
    }
    const requestedEmpId = String(body?.empId || '').trim() || DEMO_ROLE_EMP_MAP[roleKey];
    if (requestedEmpId !== DEMO_ROLE_EMP_MAP[roleKey]) {
      res.status(403).json({ok: false, error: 'Custom accounts must authenticate via /api/auth/login'});
      return;
    }
    const email = String(body?.email || '').trim().toLowerCase();
    const token = createSessionToken(roleKey, requestedEmpId, email);
    res.json({ok: true, token, roleKey, empId: requestedEmpId});
  });

  // Verify employee/manager/HR login credentials against server-side scrypt-hashed accounts
  app.post('/api/auth/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as {username?: string; password?: string} | undefined;
    const username = String(body?.username || '').trim().toLowerCase();
    const password = String(body?.password || '');

    if (!username || !password) {
      res.status(400).json({ok: false, error: 'กรุณากรอกอีเมลองค์กรและรหัสผ่าน'});
      return;
    }

    const account = storedAccounts.find(
      (a) => a.email.toLowerCase() === username || a.empId.toLowerCase() === username,
    );
    if (!account) {
      res.json({ok: false, notFound: true});
      return;
    }

    if (!verifyPassword(password, account.passwordSalt, account.passwordHash)) {
      res.status(401).json({ok: false, error: 'อีเมลองค์กรหรือรหัสผ่านไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'});
      return;
    }

    const token = createSessionToken(account.roleKey, account.empId, account.email);
    res.json({ok: true, token, account: toPublicAccount(account)});
  });

  // HR-only: list all provisioned staff accounts (sanitized, never exposes hashes)
  app.get('/api/accounts', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getSessionFromRequest(req);
    if (!session || session.roleKey !== 'hr') {
      res.status(403).json({ok: false, error: 'จำกัดสิทธิ์เฉพาะฝ่ายทรัพยากรมนุษย์ (HR) เท่านั้น'});
      return;
    }
    res.json({ok: true, accounts: storedAccounts.map(toPublicAccount)});
  });

  // HR-only: create or update an employee's corporate login account with scrypt password hashing
  app.post('/api/accounts', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getSessionFromRequest(req);
    if (!session || session.roleKey !== 'hr') {
      res.status(403).json({ok: false, error: 'จำกัดสิทธิ์เฉพาะฝ่ายทรัพยากรมนุษย์ (HR) เท่านั้น'});
      return;
    }

    const body = req.body as {
      empId?: string;
      email?: string;
      password?: string;
      roleKey?: string;
      fullName?: string;
      position?: string;
      department?: string;
      phone?: string;
      createdAt?: string;
      createdBy?: string;
    } | undefined;

    const empId = String(body?.empId || '').trim();
    const email = String(body?.email || '').trim().toLowerCase();
    const password = String(body?.password || '');
    const roleKey = String(body?.roleKey || 'employee').trim() as RoleKey;
    const fullName = String(body?.fullName || '').trim();
    const position = String(body?.position || '').trim();
    const department = String(body?.department || '').trim();
    const phone = String(body?.phone || '').trim();
    const createdAt = String(body?.createdAt || '').trim() || '28 ธ.ค. 2569';
    const createdBy = String(body?.createdBy || '').trim() || 'ฝ่ายทรัพยากรมนุษย์ (HR)';

    if (!empId || !fullName) {
      res.status(400).json({ok: false, error: 'กรุณาเลือกพนักงานและระบุชื่อ–นามสกุลให้ครบถ้วน'});
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ok: false, error: 'รูปแบบอีเมลองค์กรไม่ถูกต้อง'});
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(VALID_ROLES, roleKey)) {
      res.status(400).json({ok: false, error: 'ประเภทสิทธิ์ผู้ใช้งานไม่ถูกต้อง'});
      return;
    }

    const duplicateAccount = storedAccounts.find(
      (a) => a.email.toLowerCase() === email && a.empId !== empId,
    );
    if (duplicateAccount) {
      res.status(409).json({
        ok: false,
        error: `อีเมลองค์กร ${email} ถูกใช้งานแล้วโดย คุณ${duplicateAccount.fullName} (${duplicateAccount.empId}) ไม่สามารถใช้ซ้ำได้`,
      });
      return;
    }

    const activeEmployees = Array.isArray(sharedState?.employees)
      ? (sharedState.employees as Array<{id?: string; name?: string; email?: string}>)
      : [];
    const duplicateEmp = activeEmployees.find(
      (e) => String(e.email || '').trim().toLowerCase() === email && String(e.id || '') !== empId,
    );
    if (duplicateEmp) {
      res.status(409).json({
        ok: false,
        error: `อีเมลองค์กร ${email} ถูกใช้งานแล้วโดย คุณ${duplicateEmp.name || 'พนักงานในองค์กร'} (${duplicateEmp.id || '-'}) ไม่สามารถใช้ซ้ำได้`,
      });
      return;
    }

    const BUILTIN_DEMO_EMAILS: Record<string, {empId: string; name: string}> = {
      'thanakorn.w@smarthr.co.th': {empId: 'EMP-001', name: 'ธนกร วงศ์วานิช'},
      'pimchanok.s@smarthr.co.th': {empId: 'EMP-002', name: 'พิมพ์ชนก สุขสวัสดิ์'},
      'kittipong.c@smarthr.co.th': {empId: 'EMP-003', name: 'กิตติพงศ์ เจริญชัย'},
      'natthida.w@smarthr.co.th': {empId: 'EMP-004', name: 'ณัฐธิดา วัฒนากูล'},
    };
    const builtinOwner = BUILTIN_DEMO_EMAILS[email];
    if (
      builtinOwner &&
      builtinOwner.empId !== empId &&
      (activeEmployees.length === 0 || activeEmployees.some((e) => e.id === builtinOwner.empId))
    ) {
      res.status(409).json({
        ok: false,
        error: `อีเมลองค์กร ${email} ถูกใช้งานแล้วโดย คุณ${builtinOwner.name} (${builtinOwner.empId}) ไม่สามารถใช้ซ้ำได้`,
      });
      return;
    }

    const existingIdx = storedAccounts.findIndex((a) => a.empId === empId);
    if (existingIdx === -1 && password.length < 6) {
      res.status(400).json({ok: false, error: 'กรุณากำหนดรหัสผ่านอย่างน้อย 6 ตัวอักษร'});
      return;
    }
    if (password.length > 0 && password.length < 6) {
      res.status(400).json({ok: false, error: 'รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร'});
      return;
    }

    let saved: StoredUserAccount;
    if (existingIdx !== -1) {
      const existing = storedAccounts[existingIdx];
      const nextCreds = password
        ? hashPassword(password)
        : {salt: existing.passwordSalt, hash: existing.passwordHash};
      saved = {
        ...existing,
        email,
        roleKey,
        roleLabel: VALID_ROLES[roleKey],
        fullName,
        position: position || existing.position,
        department: department || existing.department,
        phone: phone || existing.phone,
        passwordSalt: nextCreds.salt,
        passwordHash: nextCreds.hash,
        updatedAt: createdAt,
      };
      storedAccounts[existingIdx] = saved;
      if (empId !== session.empId) {
        for (const [token, rec] of sessions.entries()) {
          if (rec.empId === empId) {
            sessions.delete(token);
          }
        }
      }
    } else {
      const creds = hashPassword(password);
      saved = {
        id: `ACC-${Date.now()}`,
        empId,
        email,
        roleKey,
        roleLabel: VALID_ROLES[roleKey],
        fullName,
        position,
        department,
        phone,
        passwordSalt: creds.salt,
        passwordHash: creds.hash,
        createdAt,
        updatedAt: createdAt,
        createdBy,
        status: 'active',
      };
      storedAccounts.unshift(saved);
    }

    savePersistedAccounts();
    syncPublicAccountsToSharedState();
    stateVersion += 1;
    savePersistedState();

    res.json({
      ok: true,
      version: stateVersion,
      account: toPublicAccount(saved),
      accounts: storedAccounts.map(toPublicAccount),
    });
  });

  // HR-only: revoke/delete a provisioned staff login account
  app.delete('/api/accounts/:empId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const session = getSessionFromRequest(req);
    if (!session || session.roleKey !== 'hr') {
      res.status(403).json({ok: false, error: 'จำกัดสิทธิ์เฉพาะฝ่ายทรัพยากรมนุษย์ (HR) เท่านั้น'});
      return;
    }
    const empId = String(req.params.empId || '').trim();
    // Always invalidate any active sessions belonging to this employee
    for (const [token, rec] of sessions.entries()) {
      if (rec.empId === empId) {
        sessions.delete(token);
      }
    }
    const idx = storedAccounts.findIndex((a) => a.empId === empId);
    if (idx === -1) {
      res.status(404).json({ok: false, error: 'ไม่พบบัญชีผู้ใช้งานนี้'});
      return;
    }
    storedAccounts.splice(idx, 1);
    savePersistedAccounts();
    syncPublicAccountsToSharedState();
    stateVersion += 1;
    savePersistedState();
    res.json({ok: true, version: stateVersion, accounts: storedAccounts.map(toPublicAccount)});
  });

  // Atomic public job application submission
  app.post('/api/applicants', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body as {
      applicant?: ApplicantRecord;
      notification?: {id: string; [key: string]: unknown};
      snapshot?: SharedStatePayload;
    } | undefined;

    const applicant = body?.applicant;
    if (
      !applicant ||
      typeof applicant !== 'object' ||
      typeof applicant.id !== 'string' ||
      !applicant.id.trim() ||
      typeof applicant.fullName !== 'string' ||
      !applicant.fullName.trim()
    ) {
      res.status(400).json({ok: false, error: 'Invalid applicant payload'});
      return;
    }

    if (!sharedState) {
      sharedState = body?.snapshot && typeof body.snapshot === 'object'
        ? {...body.snapshot}
        : {applicants: [], jobPositions: [], notifications: []};
    }

    if (!Array.isArray(sharedState.applicants)) {
      sharedState.applicants = [];
    }

    const exists = sharedState.applicants.some((a) => a && a.id === applicant.id);
    if (!exists) {
      sharedState.applicants.unshift(applicant);

      if (Array.isArray(sharedState.jobPositions) && applicant.jobId) {
        const job = sharedState.jobPositions.find((j) => j && j.id === applicant.jobId);
        if (job) {
          job.applicants = (Number(job.applicants) || 0) + 1;
          if (!job.stages) job.stages = {applied: 0, screening: 0, interview: 0, offer: 0, hired: 0};
          job.stages.applied = (Number(job.stages.applied) || 0) + 1;
        }
      }
    }

    const notif = body?.notification;
    if (notif && typeof notif === 'object' && typeof notif.id === 'string') {
      if (!Array.isArray(sharedState.notifications)) {
        sharedState.notifications = [];
      }
      if (!sharedState.notifications.some((n) => n && n.id === notif.id)) {
        sharedState.notifications.unshift(notif);
      }
    }

    stateVersion += 1;
    savePersistedState();
    res.json({ok: true, version: stateVersion, applicant, data: sharedState});
  });

  // Atomic HR applicant update (screening, interview scheduling, stage transitions)
  app.patch('/api/applicants/:id', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const appId = String(req.params.id || '').trim();
    const patch = req.body as {
      stage?: string;
      stageType?: string;
      screening?: ApplicantRecord['screening'];
      interview?: ApplicantRecord['interview'];
      hiredEmpId?: string;
      hiredAt?: string;
      notification?: {id: string; [key: string]: unknown};
    } | undefined;

    if (!appId || !patch || typeof patch !== 'object') {
      res.status(400).json({ok: false, error: 'Invalid applicant update payload'});
      return;
    }

    if (!sharedState || !Array.isArray(sharedState.applicants)) {
      res.status(404).json({ok: false, error: 'Applicant not found'});
      return;
    }

    const target = sharedState.applicants.find((a) => a && a.id === appId);
    if (!target) {
      res.status(404).json({ok: false, error: 'Applicant not found'});
      return;
    }

    const prevStage = target.stage || 'สมัครใหม่';
    if (typeof patch.stage === 'string' && patch.stage.trim()) {
      const nextStage = patch.stage.trim();
      const oldKey = STAGE_KEY_MAP[prevStage];
      const newKey = STAGE_KEY_MAP[nextStage];
      if (Array.isArray(sharedState.jobPositions) && target.jobId && oldKey !== newKey) {
        const job = sharedState.jobPositions.find((j) => j && j.id === target.jobId);
        if (job && job.stages) {
          if (oldKey && (Number(job.stages[oldKey]) || 0) > 0) {
            job.stages[oldKey] = Number(job.stages[oldKey]) - 1;
          }
          if (newKey) {
            job.stages[newKey] = (Number(job.stages[newKey]) || 0) + 1;
          }
        }
      }
      target.stage = nextStage;
    }
    if (typeof patch.stageType === 'string' && patch.stageType.trim()) {
      target.stageType = patch.stageType.trim();
    }
    if (patch.screening && typeof patch.screening === 'object') {
      target.screening = {...(target.screening || {}), ...patch.screening};
    }
    if (patch.interview && typeof patch.interview === 'object') {
      target.interview = {...(target.interview || {}), ...patch.interview};
    }
    if (typeof patch.hiredEmpId === 'string' && patch.hiredEmpId.trim()) {
      target.hiredEmpId = patch.hiredEmpId.trim();
    }
    if (typeof patch.hiredAt === 'string' && patch.hiredAt.trim()) {
      target.hiredAt = patch.hiredAt.trim();
    }

    const notif = patch.notification;
    if (notif && typeof notif === 'object' && typeof notif.id === 'string') {
      if (!Array.isArray(sharedState.notifications)) {
        sharedState.notifications = [];
      }
      if (!sharedState.notifications.some((n) => n && n.id === notif.id)) {
        sharedState.notifications.unshift(notif);
      }
    }

    stateVersion += 1;
    savePersistedState();
    res.json({ok: true, version: stateVersion, applicant: target, data: sharedState});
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
