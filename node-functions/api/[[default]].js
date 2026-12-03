import express from 'express';
import {createHmac, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';

const VAULT_FILE = resolve('/tmp', '.smd-account-data', 'accounts.json');
const SECRET_FILE = resolve('/tmp', '.smd-account-data', '.session-secret');
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const SESSION_COOKIE_NAME = 'smd_session';

function loadOrCreateSecret() {
  if (process.env['SMD_SESSION_SECRET']) {
    return process.env['SMD_SESSION_SECRET'];
  }
  if (existsSync(SECRET_FILE)) {
    try {
      const val = readFileSync(SECRET_FILE, 'utf8').trim();
      if (val.length >= 32) return val;
    } catch {
      // fall through
    }
  }
  const fresh = randomBytes(32).toString('hex');
  try {
    const dir = dirname(SECRET_FILE);
    if (!existsSync(dir)) {
      mkdirSync(dir, {recursive: true});
    }
    writeFileSync(SECRET_FILE, fresh, {encoding: 'utf8', mode: 0o600});
  } catch {
    // ignore if temp storage is read-only
  }
  return fresh;
}

const SESSION_SECRET = loadOrCreateSecret();

function loadAccounts() {
  if (!existsSync(VAULT_FILE)) return [];
  try {
    const parsed = JSON.parse(readFileSync(VAULT_FILE, 'utf8'));
    return Array.isArray(parsed.accounts) ? parsed.accounts : [];
  } catch {
    return [];
  }
}

function saveAccounts(accounts) {
  try {
    const dir = dirname(VAULT_FILE);
    if (!existsSync(dir)) {
      mkdirSync(dir, {recursive: true});
    }
    writeFileSync(VAULT_FILE, JSON.stringify({version: 1, accounts}), 'utf8');
  } catch {
    // Keep in-memory state if temp storage is unavailable
  }
}

function createPasswordHash(password) {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return {saltHex: salt.toString('hex'), hashHex: derived.toString('hex')};
}

function verifyPasswordHash(password, saltHex, expectedHashHex) {
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(expectedHashHex, 'hex');
    const derived = scryptSync(password, salt, 64);
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function signSessionToken(payload) {
  const fullPayload = {...payload, exp: Date.now() + SESSION_TTL_MS};
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString(
    'base64url',
  );
  const sig = createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function parseCookie(cookieHeader, name) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    if (part.slice(0, eqIdx).trim() === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

function verifyTokenString(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expectedSig = createHmac('sha256', SESSION_SECRET)
    .update(parts[0])
    .digest('base64url');
  const sigBuf = Buffer.from(parts[1], 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(parts[0], 'base64url').toString('utf8'),
    );
    if (!parsed.uid || !parsed.email || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function setSessionCookie(req, res, token) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${60 * 60 * 24 * 7}`,
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isHttps) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

let accounts = loadAccounts();

const app = express();
app.use(express.json({limit: '25mb'}));

app.use((err, _req, res, next) => {
  if (err && typeof err === 'object' && 'status' in err) {
    res.status(400).json({error: 'Malformed JSON request payload.'});
    return;
  }
  next(err);
});

const router = express.Router();

function requireSession(req, res) {
  const authHeader = req.headers['authorization'];
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;
  const cookieToken = parseCookie(req.headers['cookie'], SESSION_COOKIE_NAME);
  const session =
    verifyTokenString(bearerToken) || verifyTokenString(cookieToken);

  if (!session) {
    res.status(401).json({error: 'Authentication required. Please sign in.'});
    return null;
  }
  const userRecord = accounts.find((a) => a.uid === session.uid);
  if (!userRecord) {
    res.status(401).json({error: 'Account session is no longer valid.'});
    return null;
  }
  return userRecord;
}

router.post('/auth/register', (req, res) => {
  const body = req.body ?? {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const displayName =
    typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 64) : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!EMAIL_PATTERN.test(email) || email.length > 120) {
    res.status(400).json({error: 'Please enter a valid email address.'});
    return;
  }
  if (displayName.length < 2) {
    res.status(400).json({error: 'Display name must be at least 2 characters.'});
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({error: 'Password must be between 6 and 128 characters.'});
    return;
  }
  if (accounts.some((a) => a.email === email)) {
    res
      .status(409)
      .json({error: 'An account with that email already exists. Please sign in.'});
    return;
  }

  const now = new Date().toISOString();
  const {saltHex, hashHex} = createPasswordHash(password);
  const uid = `usr-${randomBytes(8).toString('hex')}`;
  const record = {
    uid,
    email,
    displayName,
    createdAt: now,
    updatedAt: now,
    passwordSaltHex: saltHex,
    passwordHashHex: hashHex,
    disks: [],
    laserKeys: [],
  };
  accounts.push(record);
  saveAccounts(accounts);

  const user = {uid, email, displayName, createdAt: now};
  const token = signSessionToken({uid, email, displayName});
  setSessionCookie(req, res, token);
  res.status(201).json({user, token});
});

router.post('/auth/login', (req, res) => {
  const body = req.body ?? {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const record = accounts.find((a) => a.email === email);
  if (!record || !verifyPasswordHash(password, record.passwordSaltHex, record.passwordHashHex)) {
    res.status(401).json({error: 'Invalid email or password.'});
    return;
  }

  const user = {
    uid: record.uid,
    email: record.email,
    displayName: record.displayName,
    createdAt: record.createdAt,
  };
  const token = signSessionToken({
    uid: record.uid,
    email: record.email,
    displayName: record.displayName,
  });
  setSessionCookie(req, res, token);
  res.status(200).json({user, token});
});

router.post('/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.status(200).json({loggedOut: true});
});

router.get('/auth/me', (req, res) => {
  const authHeader = req.headers['authorization'];
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : null;
  const cookieToken = parseCookie(req.headers['cookie'], SESSION_COOKIE_NAME);
  const session =
    verifyTokenString(bearerToken) || verifyTokenString(cookieToken);
  const record = session
    ? accounts.find((a) => a.uid === session.uid)
    : undefined;
  if (!record) {
    res.status(200).json({authenticated: false, user: null});
    return;
  }
  res.status(200).json({
    authenticated: true,
    user: {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      createdAt: record.createdAt,
    },
  });
});

router.get('/account/vault', (req, res) => {
  const record = requireSession(req, res);
  if (!record) return;
  res.status(200).json({
    disks: record.disks,
    laserKeys: record.laserKeys,
    updatedAt: record.updatedAt,
  });
});

router.put('/account/vault', (req, res) => {
  const record = requireSession(req, res);
  if (!record) return;
  const body = req.body ?? {};
  if (!Array.isArray(body.disks) || !Array.isArray(body.laserKeys)) {
    res.status(400).json({error: 'Invalid account vault payload.'});
    return;
  }
  const validDisks = body.disks
    .slice(0, 200)
    .filter((d) => d && d.magic === 'MSMD' && typeof d.id === 'string');
  const validKeys = body.laserKeys
    .slice(0, 400)
    .filter(
      (k) =>
        k &&
        typeof k.keyId === 'string' &&
        typeof k.fingerprint === 'string' &&
        typeof k.secretHex === 'string',
    );
  const now = new Date().toISOString();
  record.disks = validDisks;
  record.laserKeys = validKeys;
  record.updatedAt = now;
  saveAccounts(accounts);
  res.status(200).json({
    savedDiskCount: validDisks.length,
    savedKeyCount: validKeys.length,
    updatedAt: now,
  });
});

router.delete('/account/disks/:diskId', (req, res) => {
  const record = requireSession(req, res);
  if (!record) return;
  const diskId = String(req.params['diskId'] || '');
  const before = record.disks.length;
  record.disks = record.disks.filter((d) => d.id !== diskId);
  const deleted = record.disks.length !== before;
  if (deleted) {
    record.updatedAt = new Date().toISOString();
    saveAccounts(accounts);
  }
  res.status(200).json({deleted});
});

app.use('/api', router);
app.use('/', router);

export default app;
