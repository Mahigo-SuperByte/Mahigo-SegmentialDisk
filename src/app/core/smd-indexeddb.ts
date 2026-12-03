import {LaserKey, SmdDiskArchive} from './smd-types';

const DB_NAME = 'mahigo_segmentialdisk_db';
const DB_VERSION = 1;
const STORE_DISKS = 'disks';
const STORE_KEYS = 'laserKeys';

export interface IndexedDbVaultPayload {
  disks: SmdDiskArchive[];
  laserKeys: LaserKey[];
}

function isIndexedDbSupported(): boolean {
  return typeof indexedDB !== 'undefined';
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
