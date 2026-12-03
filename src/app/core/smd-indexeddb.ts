import {LaserKey, SmdDiskArchive} from './smd-types';

const DB_NAME = 'mahigo_segmentialdisk_db';
const DB_VERSION = 3;
const STORE_DISKS = 'disks';
const STORE_KEYS = 'laserKeys';
const STORE_ACCOUNTS = 'accounts';
const STORE_ACTIVE_SESSION = 'activeSession';

export interface IndexedDbVaultPayload {
  disks: SmdDiskArchive[];
  laserKeys: LaserKey[];
}

export interface LocalAccountProfile {
  uid: string;
  email: string;
  displayName: string;
  createdAt: string;
}

interface StoredLocalAccount extends LocalAccountProfile {
  saltHex: string;
  hashHex: string;
  disks: SmdDiskArchive[];
  laserKeys: LaserKey[];
  updatedAt: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isIndexedDbSupported(): boolean {
  return typeof indexedDB !== 'undefined';
}

function bytesToHexLocal(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytesLocal(hex: string): Uint8Array {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeHexCompare(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  let diff = 0;
  for (let i = 0; i < aHex.length; i++) {
    diff |= aHex.charCodeAt(i) ^ bHex.charCodeAt(i);
  }
  return diff === 0;
}

async function deriveAccountHashHex(
  password: string,
  saltBytes: Uint8Array,
): Promise<string> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const saltBuffer = new Uint8Array(saltBytes).buffer;
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBuffer,
      iterations: 100000,
    },
    baseKey,
    256,
  );
  return bytesToHexLocal(new Uint8Array(bits));
}

function openSmdDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbSupported()) {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DISKS)) {
        db.createObjectStore(STORE_DISKS, {keyPath: 'id'});
      }
      if (!db.objectStoreNames.contains(STORE_KEYS)) {
        db.createObjectStore(STORE_KEYS, {keyPath: 'fingerprint'});
      }
      if (!db.objectStoreNames.contains(STORE_ACCOUNTS)) {
        db.createObjectStore(STORE_ACCOUNTS, {keyPath: 'email'});
      }
      if (!db.objectStoreNames.contains(STORE_ACTIVE_SESSION)) {
        db.createObjectStore(STORE_ACTIVE_SESSION, {keyPath: 'id'});
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('Failed to open IndexedDB database.'));
  });
}

function readAllFromStore<T>(
  tx: IDBTransaction,
  storeName: string,
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () =>
      reject(req.error ?? new Error(`Failed reading ${storeName} from IndexedDB.`));
  });
}

function getOneFromStore<T>(
  tx: IDBTransaction,
  storeName: string,
  key: IDBValidKey,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () =>
      reject(req.error ?? new Error(`Failed reading key from ${storeName}.`));
  });
}

export async function loadVaultFromIndexedDb(): Promise<IndexedDbVaultPayload | null> {
  if (!isIndexedDbSupported()) {
    return null;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const tx = db.transaction([STORE_DISKS, STORE_KEYS], 'readonly');
    const [disks, laserKeys] = await Promise.all([
      readAllFromStore<SmdDiskArchive>(tx, STORE_DISKS),
      readAllFromStore<LaserKey>(tx, STORE_KEYS),
    ]);

    if (disks.length === 0 && laserKeys.length === 0) {
      return null;
    }

    disks.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );

    return {disks, laserKeys};
  } finally {
    db?.close();
  }
}

export async function saveVaultToIndexedDb(
  disks: SmdDiskArchive[],
  laserKeys: LaserKey[],
): Promise<boolean> {
  if (!isIndexedDbSupported()) {
    return false;
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const tx = db.transaction([STORE_DISKS, STORE_KEYS], 'readwrite');
    const diskStore = tx.objectStore(STORE_DISKS);
    const keyStore = tx.objectStore(STORE_KEYS);

    diskStore.clear();
    for (const disk of disks) {
      diskStore.put(disk);
    }

    keyStore.clear();
    for (const key of laserKeys) {
      keyStore.put(key);
    }

    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('IndexedDB write transaction failed.'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('IndexedDB write transaction aborted.'));
    });

    return true;
  } finally {
    db?.close();
  }
}

export async function registerAccountInIndexedDb(input: {
  email: string;
  displayName: string;
  password: string;
}): Promise<LocalAccountProfile> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.displayName.trim().slice(0, 64);
  if (!EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > 120) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanName.length < 2) {
    throw new Error('Display name must be at least 2 characters.');
  }
  if (input.password.length < 6 || input.password.length > 128) {
    throw new Error('Password must be between 6 and 128 characters.');
  }

  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const saltHex = bytesToHexLocal(salt);
  const hashHex = await deriveAccountHashHex(input.password, salt);

  const uidBytes = new Uint8Array(8);
  crypto.getRandomValues(uidBytes);
  const now = new Date().toISOString();

  const record: StoredLocalAccount = {
    uid: `usr-${bytesToHexLocal(uidBytes)}`,
    email: cleanEmail,
    displayName: cleanName,
    createdAt: now,
    updatedAt: now,
    saltHex,
    hashHex,
    disks: [],
    laserKeys: [],
  };

  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const readTx = db.transaction([STORE_ACCOUNTS], 'readonly');
    const existing = await getOneFromStore<StoredLocalAccount>(
      readTx,
      STORE_ACCOUNTS,
      cleanEmail,
    );
    if (existing) {
      throw new Error('An account with that email already exists. Please sign in.');
    }

    const writeTx = db.transaction([STORE_ACCOUNTS], 'readwrite');
    writeTx.objectStore(STORE_ACCOUNTS).put(record);
    await new Promise<void>((resolve, reject) => {
      writeTx.oncomplete = () => resolve();
      writeTx.onerror = () =>
        reject(writeTx.error ?? new Error('Failed to create IndexedDB account.'));
    });

    return {
      uid: record.uid,
      email: record.email,
      displayName: record.displayName,
      createdAt: record.createdAt,
    };
  } finally {
    db?.close();
  }
}

export async function loginAccountInIndexedDb(input: {
  email: string;
  password: string;
}): Promise<{
  user: LocalAccountProfile;
  disks: SmdDiskArchive[];
  laserKeys: LaserKey[];
}> {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !input.password) {
    throw new Error('Email and password are required.');
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const tx = db.transaction([STORE_ACCOUNTS], 'readonly');
    const record = await getOneFromStore<StoredLocalAccount>(
      tx,
      STORE_ACCOUNTS,
      cleanEmail,
    );
    if (!record) {
      throw new Error('Invalid email or password.');
    }

    const derivedHex = await deriveAccountHashHex(
      input.password,
      hexToBytesLocal(record.saltHex),
    );
    if (!timingSafeHexCompare(derivedHex, record.hashHex)) {
      throw new Error('Invalid email or password.');
    }

    return {
      user: {
        uid: record.uid,
        email: record.email,
        displayName: record.displayName,
        createdAt: record.createdAt,
      },
      disks: Array.isArray(record.disks) ? record.disks : [],
      laserKeys: Array.isArray(record.laserKeys) ? record.laserKeys : [],
    };
  } finally {
    db?.close();
  }
}

export async function saveAccountVaultInIndexedDb(
  email: string,
  disks: SmdDiskArchive[],
  laserKeys: LaserKey[],
): Promise<{savedDiskCount: number; updatedAt: string}> {
  const cleanEmail = email.trim().toLowerCase();
  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const readTx = db.transaction([STORE_ACCOUNTS], 'readonly');
    const existing = await getOneFromStore<StoredLocalAccount>(
      readTx,
      STORE_ACCOUNTS,
      cleanEmail,
    );
    if (!existing) {
      throw new Error('Account not found.');
    }

    const now = new Date().toISOString();
    const updated: StoredLocalAccount = {
      ...existing,
      disks: [...disks],
      laserKeys: [...laserKeys],
      updatedAt: now,
    };

    const writeTx = db.transaction([STORE_ACCOUNTS], 'readwrite');
    writeTx.objectStore(STORE_ACCOUNTS).put(updated);
    await new Promise<void>((resolve, reject) => {
      writeTx.oncomplete = () => resolve();
      writeTx.onerror = () =>
        reject(writeTx.error ?? new Error('Failed updating IndexedDB account vault.'));
    });

    return {savedDiskCount: updated.disks.length, updatedAt: now};
  } finally {
    db?.close();
  }
}

interface StoredActiveSession {
  id: 'current';
  email: string;
}

export async function saveActiveAccountSessionInIndexedDb(
  profile: LocalAccountProfile | null,
): Promise<void> {
  if (!isIndexedDbSupported()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const tx = db.transaction([STORE_ACTIVE_SESSION], 'readwrite');
    const store = tx.objectStore(STORE_ACTIVE_SESSION);
    if (profile) {
      const record: StoredActiveSession = {
        id: 'current',
        email: profile.email.trim().toLowerCase(),
      };
      store.put(record);
    } else {
      store.clear();
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed saving IndexedDB active session.'));
    });
  } finally {
    db?.close();
  }
}

export async function loadActiveAccountSessionFromIndexedDb(): Promise<{
  user: LocalAccountProfile;
  disks: SmdDiskArchive[];
  laserKeys: LaserKey[];
} | null> {
  if (!isIndexedDbSupported()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openSmdDatabase();
    const tx = db.transaction(
      [STORE_ACTIVE_SESSION, STORE_ACCOUNTS],
      'readonly',
    );
    const active = await getOneFromStore<StoredActiveSession>(
      tx,
      STORE_ACTIVE_SESSION,
      'current',
    );
    if (!active?.email) return null;

    const record = await getOneFromStore<StoredLocalAccount>(
      tx,
      STORE_ACCOUNTS,
      active.email,
    );
    if (!record) return null;

    return {
      user: {
        uid: record.uid,
        email: record.email,
        displayName: record.displayName,
        createdAt: record.createdAt,
      },
      disks: Array.isArray(record.disks) ? record.disks : [],
      laserKeys: Array.isArray(record.laserKeys) ? record.laserKeys : [],
    };
  } finally {
    db?.close();
  }
}
