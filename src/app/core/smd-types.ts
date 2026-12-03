export type SmdSubBrand =
  | 'SmD-R'
  | 'SmD-RW'
  | 'SmD-ROM'
  | 'SmD-X'
  | 'SmD-ISO'
  | 'SmD-G'
  | 'Baby-ray';

export type BabyRayLang = 'en' | 'ja' | 'bn';

export interface SmdBrandSpec {
  subBrand: SmdSubBrand;
  fullName: string;
  extension: string;
  mediaStyle: string;
  description: string;
  discDiameterCm: 12 | 8;
  laserWavelengthNm: number;
  trackPitchUm: number;
  minPitLengthUm: number;
  pitEncoding: string;
  encryptionMode: 'AES-256-GCM-FEK' | 'Sabee-AES-256-GCM';
  protocolSummary: string;
  canAppend: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canFinalizeLayer: boolean;
  unlimitedLayers: boolean;
  defaultLayers: number;
  supportsGameExecution?: boolean;
  supportedLanguages?: BabyRayLang[];
}

export interface LaserKey {
  keyId: string;
  label: string;
  wavelengthNm: number;
  polarizationDeg: number;
  phaseMatrix: string;
  secretHex: string;
  fingerprint: string;
  createdAt: string;
  linkedVolumeLabel?: string;
  volumePasswordRecovery?: string;
}

export interface SmdLayer {
  index: number;
  name: string;
  depthUm: number;
  wavelengthNm: number;
  finalized: boolean;
}

export interface MicroscopicPitRun {
  isPit: boolean;
  lengthT: number;
  lengthUm: number;
}

export interface PitSectorGeometry {
  totalBits: number;
  pitCount: number;
  landCount: number;
  pitDensityRatio: number;
  spiralStartTrack: number;
  spiralEndTrack: number;
  angularStartDeg: number;
  angularSweepDeg: number;
  runs: MicroscopicPitRun[];
  binaryPreview: string;
  pitAsciiPreview: string;
}

export interface EncryptedSmdFileEntry {
  id: string;
  layerIndex: number;
  finalized: boolean;
  encryptedMetaB64: string;
  metaIvB64: string;
  encryptedDataB64: string;
  dataIvB64: string;
  wrappedFekB64: string;
  fekIvB64: string;
  cipherByteLength: number;
  sha256CipherHex: string;
  pitGeometry: PitSectorGeometry;
  sabeeProtected?: boolean;
  sabeeSegments?: number;
  createdAt: string;
}

export interface SmdFileMetadata {
  name: string;
  mimeType: string;
  sizeBytes: number;
  updatedAt: string;
  notes: string;
}

export interface DecryptedSmdFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  layerIndex: number;
  finalized: boolean;
  contentBytes: Uint8Array;
  textPreview: string | null;
  updatedAt: string;
  notes: string;
  sha256CipherHex: string;
  cipherByteLength: number;
  pitGeometry: PitSectorGeometry;
  encryptionProtocol: string;
  sabeeProtected?: boolean;
  sabeeSegments?: number;
}

export interface SmdDiskArchive {
  magic: 'MSMD';
  version: 2;
  id: string;
  volumeLabel: string;
  subBrand: SmdSubBrand;
  extension: string;
  discDiameterCm?: 12 | 8;
  supportedLanguages?: BabyRayLang[];
  createdAt: string;
  updatedAt: string;
  publisher: string;
  description: string;
  saltB64: string;
  requiredKeyId: string;
  requiredKeyFingerprint: string;
  laserWavelengthNm: number;
  volumeVerifyCipherB64: string;
  volumeVerifyIvB64: string;
  layers: SmdLayer[];
  files: EncryptedSmdFileEntry[];
  protocol: {
    kdf: 'PBKDF2-HMAC-SHA256';
    kdfIterations: number;
    volumeCipher: 'AES-256-GCM';
    fileCipher: 'AES-256-GCM-PerFile-FEK';
    pitEncoding: string;
    sabeeCipher?: 'SegmentaryBinaryEncryption-v1';
  };
}
