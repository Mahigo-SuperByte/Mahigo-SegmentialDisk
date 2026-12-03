import {
  bytesToMicroscopicPits,
  createDefaultLayers,
  getBrandSpec,
} from './smd-format';
import {
  DecryptedSmdFile,
  EncryptedSmdFileEntry,
  LaserKey,
  SmdDiskArchive,
  SmdFileMetadata,
  SmdLayer,
  SmdSubBrand,
} from './smd-types';

const VOLUME_VERIFY_PLAINTEXT = 'MSMD-VOLUME-AUTH-VERIFIED-V2';
const DEFAULT_KDF_ITERATIONS = 100000;

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('Web Crypto SubtleCrypto is unavailable in this environment.');
  }
  return c.subtle;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  globalThis.crypto.getRandomValues(buf);
  return buf;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) {
    throw new Error('Invalid hexadecimal key material.');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes);
  const digest = await getSubtle().digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

export async function generateLaserKey(options: {
  label: string;
  wavelengthNm: number;
  polarizationDeg?: number;
  deterministicSeed?: string;
  linkedVolumeLabel?: string;
  volumePasswordRecovery?: string;
}): Promise<LaserKey> {
  const enc = new TextEncoder();
  let secretBytes: Uint8Array;
  let phaseBytes: Uint8Array;

  if (options.deterministicSeed) {
    const seedDigest = await getSubtle().digest(
      'SHA-256',
      enc.encode(`LASERKEY-SEED:${options.deterministicSeed}`),
    );
    secretBytes = new Uint8Array(seedDigest);
    const phaseDigest = await getSubtle().digest(
      'SHA-256',
      enc.encode(`PHASE:${options.deterministicSeed}`),
    );
    phaseBytes = new Uint8Array(phaseDigest).slice(0, 8);
  } else {
    secretBytes = randomBytes(32);
    phaseBytes = randomBytes(8);
  }

  const secretHex = bytesToHex(secretBytes);
  const phaseMatrix = bytesToHex(phaseBytes).toUpperCase();
  const fpFull = await sha256Hex(
    enc.encode(
      `MSMD-LK-FP:${options.wavelengthNm}:${phaseMatrix}:${secretHex}`,
    ),
  );
  const fingerprint = fpFull.slice(0, 16).toUpperCase();
  const keyId = `LK-${options.wavelengthNm}NM-${fingerprint.slice(0, 6)}`;

  return {
    keyId,
    label: options.label.trim() || 'Optical Master Key',
    wavelengthNm: options.wavelengthNm,
    polarizationDeg: options.polarizationDeg ?? 45,
    phaseMatrix,
    secretHex,
    fingerprint,
    createdAt: new Date().toISOString(),
    linkedVolumeLabel: options.linkedVolumeLabel,
    volumePasswordRecovery: options.volumePasswordRecovery,
  };
}

export function serializeLaserKey(key: LaserKey): string {
  return JSON.stringify(key, null, 2);
}

export function serializeLaserKeyCompact(key: LaserKey): string {
  const json = JSON.stringify(key);
  const b64 = bytesToBase64(new TextEncoder().encode(json));
  return `MSMD-LK::${b64}`;
}

export function parseLaserKeyText(raw: string): LaserKey {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('LaserKey input is empty.');
  }

  let parsed: Partial<LaserKey>;
  if (trimmed.startsWith('MSMD-LK::')) {
    const b64 = trimmed.slice('MSMD-LK::'.length).trim();
    const json = new TextDecoder().decode(base64ToBytes(b64));
    parsed = JSON.parse(json) as Partial<LaserKey>;
  } else {
    parsed = JSON.parse(trimmed) as Partial<LaserKey>;
  }

  if (
    !parsed.keyId ||
    !parsed.secretHex ||
    !parsed.fingerprint ||
    typeof parsed.wavelengthNm !== 'number'
  ) {
    throw new Error('Malformed LaserKey payload: missing required optical key fields.');
  }

  return {
    keyId: parsed.keyId,
    label: parsed.label ?? 'Imported LaserKey',
    wavelengthNm: parsed.wavelengthNm,
    polarizationDeg: parsed.polarizationDeg ?? 45,
    phaseMatrix: parsed.phaseMatrix ?? '0000000000000000',
    secretHex: parsed.secretHex,
    fingerprint: parsed.fingerprint,
    createdAt: parsed.createdAt ?? new Date().toISOString(),
    linkedVolumeLabel: parsed.linkedVolumeLabel,
    volumePasswordRecovery: parsed.volumePasswordRecovery,
  };
}

export async function deriveVolumeMasterKey(
  password: string,
  laserKey: LaserKey,
  saltBytes: Uint8Array,
  iterations = DEFAULT_KDF_ITERATIONS,
): Promise<CryptoKey> {
  if (!password) {
    throw new Error('Disk password is required.');
  }
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const combinedMaterial = enc.encode(
    `${password}::${laserKey.keyId}::${laserKey.wavelengthNm}::${laserKey.phaseMatrix}::${laserKey.secretHex}`,
  );

  const baseKey = await subtle.importKey(
    'raw',
    combinedMaterial,
    {name: 'PBKDF2'},
    false,
    ['deriveKey'],
  );

  const saltCopy = new Uint8Array(saltBytes);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy.buffer,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt', 'decrypt'],
  );
}

async function aesGcmEncrypt(
  key: CryptoKey,
  plaintext: Uint8Array,
  aadText: string,
): Promise<{cipherB64: string; ivB64: string; cipherBytes: Uint8Array}> {
  const subtle = getSubtle();
  const iv = randomBytes(12);
  const aad = new TextEncoder().encode(aadText);
  const ptCopy = new Uint8Array(plaintext);
  const cipherBuffer = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(iv).buffer,
      additionalData: aad.buffer,
    },
    key,
    ptCopy.buffer,
  );
  const cipherBytes = new Uint8Array(cipherBuffer);
  return {
    cipherB64: bytesToBase64(cipherBytes),
    ivB64: bytesToBase64(iv),
    cipherBytes,
  };
}

async function aesGcmDecrypt(
  key: CryptoKey,
  cipherB64: string,
  ivB64: string,
  aadText: string,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const cipherBytes = base64ToBytes(cipherB64);
  const ivBytes = base64ToBytes(ivB64);
  const aad = new TextEncoder().encode(aadText);
  const plainBuffer = await subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(ivBytes).buffer,
      additionalData: aad.buffer,
    },
    key,
    new Uint8Array(cipherBytes).buffer,
  );
  return new Uint8Array(plainBuffer);
}

function rotl8(byte: number, shift: number): number {
  const s = shift & 7;
  return ((byte << s) | (byte >>> (8 - s))) & 0xff;
}

function rotr8(byte: number, shift: number): number {
  const s = shift & 7;
  return ((byte >>> s) | (byte << (8 - s))) & 0xff;
}

/**
 * SegmentaryBinaryEncryption (Sabee):
 * Partitions binary payloads into 16-byte optical segments, applies per-segment
 * bit-rotation, segment-keyed XOR masking, and odd-segment byte transposition.
 */
export function sabeeEncryptBytes(
  plainBytes: Uint8Array,
  keyMaterial: Uint8Array,
): {encodedBytes: Uint8Array; segmentCount: number} {
  const segmentSize = 16;
  const out = new Uint8Array(plainBytes.length);
  const segmentCount = Math.max(1, Math.ceil(plainBytes.length / segmentSize));

  for (let seg = 0; seg < segmentCount; seg++) {
    const start = seg * segmentSize;
    const end = Math.min(plainBytes.length, start + segmentSize);
    const len = end - start;
    const rot = (seg % 7) + 1;
    const reverseSeg = seg % 2 === 1;

    for (let i = 0; i < len; i++) {
      const srcIdx = reverseSeg ? start + (len - 1 - i) : start + i;
      const mask =
        (keyMaterial[(seg + i) % keyMaterial.length] ^
          ((seg * 37 + i * 13 + 0x5a) & 0xff)) &
        0xff;
      out[start + i] = rotl8(plainBytes[srcIdx], rot) ^ mask;
    }
  }

  return {encodedBytes: out, segmentCount};
}

export function sabeeDecryptBytes(
  sabeeBytes: Uint8Array,
  keyMaterial: Uint8Array,
): Uint8Array {
  const segmentSize = 16;
  const out = new Uint8Array(sabeeBytes.length);
  const segmentCount = Math.max(1, Math.ceil(sabeeBytes.length / segmentSize));

  for (let seg = 0; seg < segmentCount; seg++) {
    const start = seg * segmentSize;
    const end = Math.min(sabeeBytes.length, start + segmentSize);
    const len = end - start;
    const rot = (seg % 7) + 1;
    const reverseSeg = seg % 2 === 1;

    for (let i = 0; i < len; i++) {
      const mask =
        (keyMaterial[(seg + i) % keyMaterial.length] ^
          ((seg * 37 + i * 13 + 0x5a) & 0xff)) &
        0xff;
      const restoredByte = rotr8(sabeeBytes[start + i] ^ mask, rot);
      const dstIdx = reverseSeg ? start + (len - 1 - i) : start + i;
      out[dstIdx] = restoredByte;
    }
  }

  return out;
}

export async function encryptFileEntry(params: {
  vmk: CryptoKey;
  diskId: string;
  subBrand: SmdSubBrand;
  layerIndex: number;
  fileId: string;
  orderIndex: number;
  finalized: boolean;
  metadata: SmdFileMetadata;
  contentBytes: Uint8Array;
}): Promise<EncryptedSmdFileEntry> {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const spec = getBrandSpec(params.subBrand);

  // Per-file unique 256-bit File Encryption Key (FEK)
  const rawFek = randomBytes(32);
  const fekKey = await subtle.importKey(
    'raw',
    new Uint8Array(rawFek).buffer,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt', 'decrypt'],
  );

  const useSabee = spec.encryptionMode === 'Sabee-AES-256-GCM';
  let payloadToSeal = params.contentBytes;
  let sabeeSegments = 0;
  if (useSabee) {
    const sabee = sabeeEncryptBytes(params.contentBytes, rawFek);
    payloadToSeal = sabee.encodedBytes;
    sabeeSegments = sabee.segmentCount;
  }

  const dataEnc = await aesGcmEncrypt(
    fekKey,
    payloadToSeal,
    `${params.diskId}:${params.fileId}:data`,
  );

  const metaBytes = enc.encode(JSON.stringify(params.metadata));
  const metaEnc = await aesGcmEncrypt(
    fekKey,
    metaBytes,
    `${params.diskId}:${params.fileId}:meta`,
  );

  // Wrap the per-file FEK using the Volume Master Key
  const fekWrap = await aesGcmEncrypt(
    params.vmk,
    rawFek,
    `${params.diskId}:${params.fileId}:fek`,
  );

  const sha256CipherHex = await sha256Hex(dataEnc.cipherBytes);
  const pitGeometry = bytesToMicroscopicPits(
    dataEnc.cipherBytes,
    spec,
    params.layerIndex,
    params.orderIndex,
  );

  return {
    id: params.fileId,
    layerIndex: params.layerIndex,
    finalized: params.finalized,
    encryptedMetaB64: metaEnc.cipherB64,
    metaIvB64: metaEnc.ivB64,
    encryptedDataB64: dataEnc.cipherB64,
    dataIvB64: dataEnc.ivB64,
    wrappedFekB64: fekWrap.cipherB64,
    fekIvB64: fekWrap.ivB64,
    cipherByteLength: dataEnc.cipherBytes.length,
    sha256CipherHex,
    pitGeometry,
    sabeeProtected: useSabee,
    sabeeSegments: useSabee ? sabeeSegments : undefined,
    createdAt: params.metadata.updatedAt,
  };
}

function tryDecodeTextPreview(
  bytes: Uint8Array,
  mimeType: string,
  fileName: string,
): string | null {
  const isTextLike =
    mimeType.startsWith('text/') ||
    mimeType.includes('json') ||
    mimeType.includes('xml') ||
    mimeType.includes('javascript') ||
    mimeType.includes('typescript') ||
    /\.(txt|md|json|csv|xml|html|css|ts|js|yaml|yml|log|ini|conf|svg)$/i.test(
      fileName,
    );

  if (!isTextLike) {
    return null;
  }

  try {
    return new TextDecoder('utf-8', {fatal: false}).decode(bytes);
  } catch {
    return null;
  }
}

export async function decryptFileEntry(params: {
  vmk: CryptoKey;
  diskId: string;
  entry: EncryptedSmdFileEntry;
  subBrand: SmdSubBrand;
}): Promise<DecryptedSmdFile> {
  const subtle = getSubtle();

  let rawFek: Uint8Array;
  try {
    rawFek = await aesGcmDecrypt(
      params.vmk,
      params.entry.wrappedFekB64,
      params.entry.fekIvB64,
      `${params.diskId}:${params.entry.id}:fek`,
    );
  } catch {
    throw new Error(
      `Failed to unwrap File Encryption Key for entry ${params.entry.id}. Key mismatch or tampered sector.`,
    );
  }

  const fekKey = await subtle.importKey(
    'raw',
    new Uint8Array(rawFek).buffer,
    {name: 'AES-GCM', length: 256},
    false,
    ['decrypt'],
  );

  const metaBytes = await aesGcmDecrypt(
    fekKey,
    params.entry.encryptedMetaB64,
    params.entry.metaIvB64,
    `${params.diskId}:${params.entry.id}:meta`,
  );
  const metadata = JSON.parse(new TextDecoder().decode(metaBytes)) as SmdFileMetadata;

  const sealedBytes = await aesGcmDecrypt(
    fekKey,
    params.entry.encryptedDataB64,
    params.entry.dataIvB64,
    `${params.diskId}:${params.entry.id}:data`,
  );

  const contentBytes = params.entry.sabeeProtected
    ? sabeeDecryptBytes(sealedBytes, rawFek)
    : sealedBytes;

  const spec = getBrandSpec(params.subBrand);

  return {
    id: params.entry.id,
    name: metadata.name,
    mimeType: metadata.mimeType,
    sizeBytes: metadata.sizeBytes,
    layerIndex: params.entry.layerIndex,
    finalized: params.entry.finalized,
    contentBytes,
    textPreview: tryDecodeTextPreview(contentBytes, metadata.mimeType, metadata.name),
    updatedAt: metadata.updatedAt,
    notes: metadata.notes,
    sha256CipherHex: params.entry.sha256CipherHex,
    cipherByteLength: params.entry.cipherByteLength,
    pitGeometry: params.entry.pitGeometry,
    encryptionProtocol: params.entry.sabeeProtected
      ? `${spec.pitEncoding} · Sabee + AES-256-GCM (Per-File FEK)`
      : `${spec.pitEncoding} · AES-256-GCM (Per-File FEK)`,
    sabeeProtected: params.entry.sabeeProtected,
    sabeeSegments: params.entry.sabeeSegments,
  };
}

export interface InitialFileInput {
  id?: string;
  name: string;
  mimeType: string;
  contentBytes: Uint8Array;
  layerIndex: number;
  notes?: string;
  finalized?: boolean;
}

export async function createEncryptedDiskArchive(params: {
  id?: string;
  volumeLabel: string;
  subBrand: SmdSubBrand;
  publisher: string;
  description: string;
  password: string;
  laserKey: LaserKey;
  layers?: SmdLayer[];
  initialFiles?: InitialFileInput[];
  kdfIterations?: number;
}): Promise<{disk: SmdDiskArchive; vmk: CryptoKey; decryptedFiles: DecryptedSmdFile[]}> {
  const spec = getBrandSpec(params.subBrand);
  const diskId = params.id ?? `smd-${bytesToHex(randomBytes(6))}`;
  const saltBytes = randomBytes(16);
  const iterations = params.kdfIterations ?? DEFAULT_KDF_ITERATIONS;
  const now = new Date().toISOString();

  const vmk = await deriveVolumeMasterKey(
    params.password,
    params.laserKey,
    saltBytes,
    iterations,
  );

  const verifyEnc = await aesGcmEncrypt(
    vmk,
    new TextEncoder().encode(VOLUME_VERIFY_PLAINTEXT),
    `${diskId}:volume-verify`,
  );

  const layers = params.layers ?? createDefaultLayers(params.subBrand);
  const entries: EncryptedSmdFileEntry[] = [];
  const decryptedFiles: DecryptedSmdFile[] = [];

  const inputs = params.initialFiles ?? [];
  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i];
    const layer = layers.find((l) => l.index === item.layerIndex) ?? layers[0];
    const fileId = item.id ?? `file-${bytesToHex(randomBytes(5))}`;
    const finalized =
      item.finalized ??
      (layer.finalized ||
        params.subBrand === 'SmD-ROM' ||
        params.subBrand === 'SmD-ISO' ||
        params.subBrand === 'SmD-G');

    const metadata: SmdFileMetadata = {
      name: item.name,
      mimeType: item.mimeType,
      sizeBytes: item.contentBytes.length,
      updatedAt: now,
      notes: item.notes ?? '',
    };

    const entry = await encryptFileEntry({
      vmk,
      diskId,
      subBrand: params.subBrand,
      layerIndex: layer.index,
      fileId,
      orderIndex: i,
      finalized,
      metadata,
      contentBytes: item.contentBytes,
    });
    entries.push(entry);

    decryptedFiles.push({
      id: fileId,
      name: metadata.name,
      mimeType: metadata.mimeType,
      sizeBytes: metadata.sizeBytes,
      layerIndex: layer.index,
      finalized,
      contentBytes: item.contentBytes,
      textPreview: tryDecodeTextPreview(item.contentBytes, metadata.mimeType, metadata.name),
      updatedAt: now,
      notes: metadata.notes,
      sha256CipherHex: entry.sha256CipherHex,
      cipherByteLength: entry.cipherByteLength,
      pitGeometry: entry.pitGeometry,
      encryptionProtocol: entry.sabeeProtected
        ? `${spec.pitEncoding} · Sabee + AES-256-GCM (Per-File FEK)`
        : `${spec.pitEncoding} · AES-256-GCM (Per-File FEK)`,
      sabeeProtected: entry.sabeeProtected,
      sabeeSegments: entry.sabeeSegments,
    });
  }

  const disk: SmdDiskArchive = {
    magic: 'MSMD',
    version: 2,
    id: diskId,
    volumeLabel: params.volumeLabel.trim() || 'UNTITLED_SMD',
    subBrand: params.subBrand,
    extension: spec.extension,
    discDiameterCm: spec.discDiameterCm,
    supportedLanguages: spec.supportedLanguages,
    createdAt: now,
    updatedAt: now,
    publisher: params.publisher.trim() || 'Mahigo Optical Mastering',
    description: params.description.trim(),
    saltB64: bytesToBase64(saltBytes),
    requiredKeyId: params.laserKey.keyId,
    requiredKeyFingerprint: params.laserKey.fingerprint,
    laserWavelengthNm: spec.laserWavelengthNm,
    volumeVerifyCipherB64: verifyEnc.cipherB64,
    volumeVerifyIvB64: verifyEnc.ivB64,
    layers,
    files: entries,
    protocol: {
      kdf: 'PBKDF2-HMAC-SHA256',
      kdfIterations: iterations,
      volumeCipher: 'AES-256-GCM',
      fileCipher: 'AES-256-GCM-PerFile-FEK',
      pitEncoding: spec.pitEncoding,
      sabeeCipher:
        spec.encryptionMode === 'Sabee-AES-256-GCM'
          ? 'SegmentaryBinaryEncryption-v1'
          : undefined,
    },
  };

  return {disk, vmk, decryptedFiles};
}

export async function unlockEncryptedDiskArchive(
  disk: SmdDiskArchive,
  password: string,
  laserKey: LaserKey,
): Promise<{vmk: CryptoKey; decryptedFiles: DecryptedSmdFile[]}> {
  if (laserKey.fingerprint !== disk.requiredKeyFingerprint) {
    throw new Error(
      `LaserKey mismatch: This volume requires ${disk.requiredKeyId} (${disk.laserWavelengthNm}nm, FP ${disk.requiredKeyFingerprint}).`,
    );
  }

  const saltBytes = base64ToBytes(disk.saltB64);
  const vmk = await deriveVolumeMasterKey(
    password,
    laserKey,
    saltBytes,
    disk.protocol.kdfIterations,
  );

  try {
    const verifyPlain = await aesGcmDecrypt(
      vmk,
      disk.volumeVerifyCipherB64,
      disk.volumeVerifyIvB64,
      `${disk.id}:volume-verify`,
    );
    const decoded = new TextDecoder().decode(verifyPlain);
    if (decoded !== VOLUME_VERIFY_PLAINTEXT) {
      throw new Error('Volume verification token mismatch.');
    }
  } catch {
    throw new Error(
      'Decryption failed: Invalid disk password or corrupted LaserKey optical phase.',
    );
  }

  const decryptedFiles: DecryptedSmdFile[] = [];
  for (const entry of disk.files) {
    const dec = await decryptFileEntry({
      vmk,
      diskId: disk.id,
      entry,
      subBrand: disk.subBrand,
    });
    decryptedFiles.push(dec);
  }

  return {vmk, decryptedFiles};
}
