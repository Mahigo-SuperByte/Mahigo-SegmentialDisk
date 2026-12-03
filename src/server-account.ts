import {createHmac, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve, sep} from 'node:path';
import type {LaserKey, SmdDiskArchive} from './app/core/smd-types';

export interface SmdAccountProfile {
  uid: string;
  email: string;
  displayName: string;
  createdAt: string;
}

interface StoredAccountRecord extends SmdAccountProfile {
  passwordSaltHex: string;
  passwordHashHex: string;
  disks: SmdDiskArchive[];
  laserKeys: LaserKey[];
  updatedAt: string;
}

interface PersistedAccountFile {
  version: 1;
  accounts: StoredAccountRecord[];
}

export interface SessionTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  exp: number;
}

const DEFAULT_DATA_DIR = resolve(process.cwd(), '.smd-account-data');
const DEFAULT_VAULT_FILE = resolve(DEFAULT_DATA_DIR, 'accounts.json');
const TMP_VAULT_FILE = resolve('/tmp', '.smd-account-data', 'accounts.json');
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
export const SMD_SESSION_COOKIE = 'smd_session';

export function parseCookieValue(
  cookieHeader: string | undefined,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function createPasswordHash(password: string): {
  saltHex: string;
  hashHex: string;
} {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return {
    saltHex: salt.toString('hex'),
    hashHex: derived.toString('hex'),
  };
}

export function verifyPasswordHash(
  password: string,
  saltHex: string,
  expectedHashHex: string,
): boolean {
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

export function signSessionToken(
  payload: Omit<SessionTokenPayload, 'exp'>,
  secret: string,
  ttlMs = SESSION_TTL_MS,
): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + ttlMs,
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(
  token: string,
  secret: string,
): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = createHmac('sha256', secret).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as Partial<SessionTokenPayload>;
    if (
      !parsed.uid ||
      !parsed.email ||
      !parsed.displayName ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: parsed.email,
      displayName: parsed.displayName,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export class SmdAccountVaultStore {
  private storageFilePath: string | null;
  private readonly sessionSecret: string;
  private accounts: StoredAccountRecord[] = [];

  constructor(options?: {
    storageFilePath?: string | null;
    sessionSecret?: string;
  }) {
    const requestedPath =
      options?.storageFilePath === undefined
        ? DEFAULT_VAULT_FILE
        : options.storageFilePath;

    if (requestedPath !== null) {
      const resolved = resolve(requestedPath);
      const baseDir = resolve(dirname(resolved));
      if (!resolved.startsWith(baseDir + sep)) {
        throw new Error('Invalid account storage path configuration.');
      }
      this.storageFilePath = resolved;
      this.loadFromDisk();
    } else {
      this.storageFilePath = null;
    }

    this.sessionSecret =
      options?.sessionSecret ||
      process.env['SMD_SESSION_SECRET'] ||
      this.loadOrCreateRuntimeSecret();
  }

  private loadOrCreateRuntimeSecret(): string {
    if (!this.storageFilePath) {
      return randomBytes(32).toString('hex');
    }
    const candidates = [
      resolve(dirname(this.storageFilePath), '.session-secret'),
      resolve(dirname(TMP_VAULT_FILE), '.session-secret'),
    ];
    for (const secretPath of candidates) {
      if (existsSync(secretPath)) {
        try {
          const val = readFileSync(secretPath, 'utf8').trim();
          if (val.length >= 32) return val;
        } catch {
          // try next candidate
        }
      }
    }
    const fresh = randomBytes(32).toString('hex');
    for (const secretPath of candidates) {
      try {
        const dir = dirname(secretPath);
        if (!existsSync(dir)) {
          mkdirSync(dir, {recursive: true});
        }
        writeFileSync(secretPath, fresh, {encoding: 'utf8', mode: 0o600});
        return fresh;
      } catch {
        // try next writable location
      }
    }
    return fresh;
  }

  private loadFromDisk(): void {
    const candidatePath =
      this.storageFilePath && existsSync(this.storageFilePath)
        ? this.storageFilePath
        : this.storageFilePath === DEFAULT_VAULT_FILE && existsSync(TMP_VAULT_FILE)
          ? TMP_VAULT_FILE
          : null;

    if (!candidatePath) {
      this.accounts = [];
      return;
    }
    try {
      const raw = readFileSync(candidatePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedAccountFile>;
      this.accounts = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    } catch {
      this.accounts = [];
    }
  }

  private saveToDisk(): void {
    if (!this.storageFilePath) return;
    const payload: PersistedAccountFile = {
      version: 1,
      accounts: this.accounts,
    };
    const serialized = JSON.stringify(payload);
    try {
      const dir = dirname(this.storageFilePath);
      if (!existsSync(dir)) {
        mkdirSync(dir, {recursive: true});
      }
      writeFileSync(this.storageFilePath, serialized, 'utf8');
    } catch {
      if (this.storageFilePath === DEFAULT_VAULT_FILE) {
        try {
          const tmpDir = dirname(TMP_VAULT_FILE);
          if (!existsSync(tmpDir)) {
            mkdirSync(tmpDir, {recursive: true});
          }
          writeFileSync(TMP_VAULT_FILE, serialized, 'utf8');
          this.storageFilePath = TMP_VAULT_FILE;
        } catch {
          // Ephemeral memory-only fallback if filesystem is completely read-only
        }
      }
    }
  }

  authenticateToken(authHeader: string | undefined): SessionTokenPayload | null {
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return null;
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token, this.sessionSecret);
    if (!payload) return null;
    const exists = this.accounts.some((a) => a.uid === payload.uid);
    return exists ? payload : null;
  }

  authenticateRequest(
    authHeader: string | undefined,
    cookieHeader: string | undefined,
  ): SessionTokenPayload | null {
    const bearer = this.authenticateToken(authHeader);
    if (bearer) return bearer;
    const cookieToken = parseCookieValue(cookieHeader, SMD_SESSION_COOKIE);
    if (!cookieToken) return null;
    const payload = verifySessionToken(cookieToken, this.sessionSecret);
    if (!payload) return null;
    const exists = this.accounts.some((a) => a.uid === payload.uid);
    return exists ? payload : null;
  }

  registerAccount(input: {
    email: string;
    displayName: string;
    password: string;
  }): {user: SmdAccountProfile; token: string} {
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanName = input.displayName.trim().slice(0, 64);
    const password = input.password;

    if (!EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 120) {
      throw new Error('Please enter a valid email address.');
    }
    if (cleanName.length < 2) {
      throw new Error('Display name must be at least 2 characters.');
    }
    if (password.length < 6 || password.length > 128) {
      throw new Error('Password must be between 6 and 128 characters.');
    }

    if (this.accounts.some((a) => a.email === cleanEmail)) {
      throw new Error('An account with that email already exists. Please sign in.');
    }

    const now = new Date().toISOString();
    const {saltHex, hashHex} = createPasswordHash(password);
    const uid = `usr-${randomBytes(8).toString('hex')}`;

    const record: StoredAccountRecord = {
      uid,
      email: cleanEmail,
      displayName: cleanName,
      createdAt: now,
      updatedAt: now,
      passwordSaltHex: saltHex,
      passwordHashHex: hashHex,
      disks: [],
      laserKeys: [],
    };

    this.accounts.push(record);
    this.saveToDisk();

    const user: SmdAccountProfile = {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      createdAt: record.createdAt,
    };

    const token = signSessionToken(
      {uid: user.uid, email: user.email, displayName: user.displayName},
      this.sessionSecret,
    );

    return {user, token};
  }

  loginAccount(input: {
    email: string;
    password: string;
  }): {user: SmdAccountProfile; token: string} {
    const cleanEmail = input.email.trim().toLowerCase();
    const password = input.password;

    if (!cleanEmail || !password) {
      throw new Error('Email and password are required.');
    }

    const record = this.accounts.find((a) => a.email === cleanEmail);
    if (
      !record ||
      !verifyPasswordHash(password, record.passwordSaltHex, record.passwordHashHex)
    ) {
      throw new Error('Invalid email or password.');
    }

    const user: SmdAccountProfile = {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      createdAt: record.createdAt,
    };

    const token = signSessionToken(
      {uid: user.uid, email: user.email, displayName: user.displayName},
      this.sessionSecret,
    );

    return {user, token};
  }

  getProfile(uid: string): SmdAccountProfile | null {
    const record = this.accounts.find((a) => a.uid === uid);
    if (!record) return null;
    return {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      createdAt: record.createdAt,
    };
  }

  getAccountVault(uid: string): {
    disks: SmdDiskArchive[];
    laserKeys: LaserKey[];
    updatedAt: string;
  } {
    const record = this.accounts.find((a) => a.uid === uid);
    if (!record) {
      throw new Error('Account not found.');
    }
    return {
      disks: record.disks,
      laserKeys: record.laserKeys,
      updatedAt: record.updatedAt,
    };
  }

  saveAccountVault(
    uid: string,
    disks: SmdDiskArchive[],
    laserKeys: LaserKey[],
  ): {savedDiskCount: number; savedKeyCount: number; updatedAt: string} {
    const record = this.accounts.find((a) => a.uid === uid);
    if (!record) {
      throw new Error('Account not found.');
    }
    if (!Array.isArray(disks) || !Array.isArray(laserKeys)) {
      throw new Error('Invalid account vault payload.');
    }
    if (disks.length > 200 || laserKeys.length > 400) {
      throw new Error('Account vault item limit exceeded.');
    }

    const validDisks = disks.filter(
      (d) => d && d.magic === 'MSMD' && typeof d.id === 'string' && d.id.length <= 128,
    );
    const validKeys = laserKeys.filter(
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
    this.saveToDisk();

    return {
      savedDiskCount: validDisks.length,
      savedKeyCount: validKeys.length,
      updatedAt: now,
    };
  }

  deleteAccountDisk(uid: string, diskId: string): boolean {
    const record = this.accounts.find((a) => a.uid === uid);
    if (!record) {
      throw new Error('Account not found.');
    }
    const before = record.disks.length;
    record.disks = record.disks.filter((d) => d.id !== diskId);
    if (record.disks.length !== before) {
      record.updatedAt = new Date().toISOString();
      this.saveToDisk();
      return true;
    }
    return false;
  }
}
