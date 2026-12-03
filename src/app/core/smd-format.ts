import {
  EncryptedSmdFileEntry,
  MicroscopicPitRun,
  PitSectorGeometry,
  SmdBrandSpec,
  SmdDiskArchive,
  SmdLayer,
  SmdSubBrand,
} from './smd-types';

export const SMD_BRAND_SPECS: Record<SmdSubBrand, SmdBrandSpec> = {
  'SmD-X': {
    subBrand: 'SmD-X',
    fullName: 'SegmentialDisk eXtended Stack',
    extension: '.smdx',
    mediaStyle: 'Multi-Layer Holographic Archive (Unlimited Depth)',
    description:
      'Flagship Mahigo holographic optical container with unbounded Z-plane layer stacking, per-file AES-256-GCM wrapped keys, and deep-UV multiplexing.',
    discDiameterCm: 12,
    laserWavelengthNm: 380,
    trackPitchUm: 0.28,
    minPitLengthUm: 0.14,
    pitEncoding: 'HoloStack-256 NRZI',
    encryptionMode: 'AES-256-GCM-FEK',
    protocolSummary: 'AES-256-GCM + Per-File FEK + PBKDF2-SHA256 + LaserKey',
    canAppend: true,
    canEdit: true,
    canDelete: true,
    canFinalizeLayer: true,
    unlimitedLayers: true,
    defaultLayers: 3,
  },
  'SmD-RW': {
    subBrand: 'SmD-RW',
    fullName: 'SegmentialDisk ReWritable',
    extension: '.smdrw',
    mediaStyle: 'Phase-Change ReWritable Optical Media',
    description:
      'CD-RW styled rewritable holographic disk supporting live sector reclamation, in-place file re-encryption, and multi-layer expansion.',
    discDiameterCm: 12,
    laserWavelengthNm: 450,
    trackPitchUm: 0.42,
    minPitLengthUm: 0.22,
    pitEncoding: 'PCM-Holo16 EFM+',
    encryptionMode: 'AES-256-GCM-FEK',
    protocolSummary: 'AES-256-GCM + Per-File FEK + PBKDF2-SHA256 + LaserKey',
    canAppend: true,
    canEdit: true,
    canDelete: true,
    canFinalizeLayer: false,
    unlimitedLayers: true,
    defaultLayers: 2,
  },
  'SmD-R': {
    subBrand: 'SmD-R',
    fullName: 'SegmentialDisk Recordable',
    extension: '.smdr',
    mediaStyle: 'Write-Once Appendable Holographic Media',
    description:
      'CD-R styled archival optical medium. Finalized layers and burned files are cryptographically immutable; new sessions append onto fresh holographic layers.',
    discDiameterCm: 12,
    laserWavelengthNm: 405,
    trackPitchUm: 0.5,
    minPitLengthUm: 0.26,
    pitEncoding: 'EFM-Holo8 Dye-Pit',
    encryptionMode: 'AES-256-GCM-FEK',
    protocolSummary: 'AES-256-GCM + Per-File FEK + PBKDF2-SHA256 + LaserKey',
    canAppend: true,
    canEdit: false,
    canDelete: false,
    canFinalizeLayer: true,
    unlimitedLayers: true,
    defaultLayers: 2,
  },
  'SmD-ROM': {
    subBrand: 'SmD-ROM',
    fullName: 'SegmentialDisk Read-Only Memory',
    extension: '.smdrom',
    mediaStyle: 'Pressed Master Read-Only Distribution',
    description:
      'CD-ROM styled factory-pressed optical master. Strictly read-only across all holographic planes; clone to SmD-RW or SmD-X to modify.',
    discDiameterCm: 12,
    laserWavelengthNm: 532,
    trackPitchUm: 0.65,
    minPitLengthUm: 0.34,
    pitEncoding: 'Pressed-Pit Binary (PPB-128)',
    encryptionMode: 'AES-256-GCM-FEK',
    protocolSummary: 'AES-256-GCM + Per-File FEK + PBKDF2-SHA256 + LaserKey',
    canAppend: false,
    canEdit: false,
    canDelete: false,
    canFinalizeLayer: false,
    unlimitedLayers: false,
    defaultLayers: 2,
  },
  'SmD-ISO': {
    subBrand: 'SmD-ISO',
    fullName: 'SegmentialDisk ISO/IMG Raw Image',
    extension: '.smdiso',
    mediaStyle: 'Sector-Aligned ISO/IMG Optical Disk Image',
    description:
      '2048-byte sector-aligned optical disk image container compatible with standard ISO/IMG style transport while preserving holographic layer tables.',
    discDiameterCm: 12,
    laserWavelengthNm: 488,
    trackPitchUm: 0.55,
    minPitLengthUm: 0.28,
    pitEncoding: 'ISO-9660-Holo Sector Stream',
    encryptionMode: 'AES-256-GCM-FEK',
    protocolSummary: 'AES-256-GCM + Per-File FEK + PBKDF2-SHA256 + LaserKey',
    canAppend: false,
    canEdit: false,
    canDelete: false,
    canFinalizeLayer: false,
    unlimitedLayers: false,
    defaultLayers: 2,
  },
  'SmD-G': {
    subBrand: 'SmD-G',
    fullName: 'SegmentialDisk Game',
    extension: '.smdg',
    mediaStyle: '32-Bit Optical Game Disc (PlayStation / Saturn Style)',
    description:
      'Console-grade 12cm optical game disc storing Metadata, Assets, 32-bit custom x86 Game Code, and Functions encrypted with SegmentaryBinaryEncryption (Sabee) and LaserKey lock.',
    discDiameterCm: 12,
    laserWavelengthNm: 405,
    trackPitchUm: 0.32,
    minPitLengthUm: 0.16,
    pitEncoding: 'Sabee-32X Console Pit',
    encryptionMode: 'Sabee-AES-256-GCM',
    protocolSummary: 'Sabee (SegmentaryBinaryEncryption) + AES-256-GCM + LaserKey',
    canAppend: false,
    canEdit: false,
    canDelete: false,
    canFinalizeLayer: false,
    unlimitedLayers: false,
    defaultLayers: 3,
    supportsGameExecution: true,
  },
  'Baby-ray': {
    subBrand: 'Baby-ray',
    fullName: 'Baby-ray Bilingual Mini Optical Disc',
    extension: '.smdbr',
    mediaStyle: '8cm Mini Optical Disc (GameCube Style · JA/BN/EN)',
    description:
      'Compact 8cm mini-optical disc inspired by GameCube media with native trilingual Japanese (日本語), Bengali (বাংলা), and English metadata and media asset support.',
    discDiameterCm: 8,
    laserWavelengthNm: 445,
    trackPitchUm: 0.38,
    minPitLengthUm: 0.19,
    pitEncoding: 'BabyRay-TriLang-NRZI',
    encryptionMode: 'AES-256-GCM-FEK',
    protocolSummary: 'AES-256-GCM + Per-File FEK + Trilingual Header + LaserKey',
    canAppend: true,
    canEdit: true,
    canDelete: true,
    canFinalizeLayer: false,
    unlimitedLayers: true,
    defaultLayers: 2,
    supportedLanguages: ['en', 'ja', 'bn'],
  },
};

export const ALL_SUB_BRANDS: SmdSubBrand[] = [
  'SmD-X',
  'SmD-RW',
  'SmD-R',
  'SmD-ROM',
  'SmD-ISO',
  'SmD-G',
  'Baby-ray',
];

export function getBrandSpec(subBrand: SmdSubBrand): SmdBrandSpec {
  return SMD_BRAND_SPECS[subBrand];
}

export function createDefaultLayers(
  subBrand: SmdSubBrand,
  layerCount?: number,
): SmdLayer[] {
  const spec = getBrandSpec(subBrand);
  const count = Math.max(1, layerCount ?? spec.defaultLayers);
  const layers: SmdLayer[] = [];

  for (let i = 0; i < count; i++) {
    const finalized =
      subBrand === 'SmD-ROM' ||
      subBrand === 'SmD-ISO' ||
      subBrand === 'SmD-G' ||
      (subBrand === 'SmD-R' && i === 0);

    layers.push({
      index: i,
      name: `Holographic Plane L${i}`,
      depthUm: Number((12.5 + i * 18.4).toFixed(1)),
      wavelengthNm: spec.laserWavelengthNm + i * 12,
      finalized,
    });
  }

  return layers;
}

export function createNextLayer(
  existingLayers: SmdLayer[],
  subBrand: SmdSubBrand,
): SmdLayer {
  const spec = getBrandSpec(subBrand);
  if (!spec.unlimitedLayers) {
    throw new Error(
      `${subBrand} is a fixed-layer read-only format and cannot stack additional holographic layers.`,
    );
  }
  const nextIndex =
    existingLayers.length > 0
      ? Math.max(...existingLayers.map((l) => l.index)) + 1
      : 0;

  return {
    index: nextIndex,
    name: `Holographic Plane L${nextIndex}`,
    depthUm: Number((12.5 + nextIndex * 18.4).toFixed(1)),
    wavelengthNm: spec.laserWavelengthNm + (nextIndex % 6) * 12,
    finalized: false,
  };
}

export function assertCanAddFile(
  disk: Pick<SmdDiskArchive, 'subBrand' | 'layers'>,
  layerIndex: number,
): void {
  const spec = getBrandSpec(disk.subBrand);
  if (!spec.canAppend) {
    throw new Error(
      `Write blocked: ${disk.subBrand} (${spec.extension}) is read-only. Clone this disk to SmD-RW or SmD-X to add files.`,
    );
  }
  const layer = disk.layers.find((l) => l.index === layerIndex);
  if (!layer) {
    throw new Error(`Holographic Layer L${layerIndex} does not exist on this disk.`);
  }
  if (layer.finalized) {
    throw new Error(
      `Layer L${layerIndex} is finalized (${disk.subBrand} write-once lock). Spawn or select an open layer to append data.`,
    );
  }
}

export function assertCanEditFile(
  disk: Pick<SmdDiskArchive, 'subBrand' | 'layers'>,
  entry: Pick<EncryptedSmdFileEntry, 'finalized' | 'layerIndex'>,
): void {
  const spec = getBrandSpec(disk.subBrand);
  if (!spec.canEdit) {
    throw new Error(
      `Edit blocked: ${disk.subBrand} does not permit modifying stored sectors. Clone to SmD-RW or SmD-X to edit.`,
    );
  }
  const layer = disk.layers.find((l) => l.index === entry.layerIndex);
  if (entry.finalized || layer?.finalized) {
    throw new Error(
      `Edit blocked: File is sealed in finalized Layer L${entry.layerIndex}.`,
    );
  }
}

export function assertCanDeleteFile(
  disk: Pick<SmdDiskArchive, 'subBrand' | 'layers'>,
  entry: Pick<EncryptedSmdFileEntry, 'finalized' | 'layerIndex'>,
): void {
  const spec = getBrandSpec(disk.subBrand);
  if (!spec.canDelete) {
    throw new Error(
      `Delete blocked: ${disk.subBrand} enforces immutable pit preservation. Clone to SmD-RW or SmD-X to delete.`,
    );
  }
  const layer = disk.layers.find((l) => l.index === entry.layerIndex);
  if (entry.finalized || layer?.finalized) {
    throw new Error(
      `Delete blocked: Layer L${entry.layerIndex} has been finalized.`,
    );
  }
}

/**
 * Deterministically maps encrypted AES-256-GCM ciphertext bytes into optical
 * NRZI / EFM-style microscopic pit-and-land runs (3T to 11T run lengths) and
 * spiral track coordinates on the holographic plane.
 */
export function bytesToMicroscopicPits(
  cipherBytes: Uint8Array,
  spec: SmdBrandSpec,
  layerIndex: number,
  fileOrderIndex: number,
): PitSectorGeometry {
  const sampleLimit = Math.min(cipherBytes.length, 64);
  const runs: MicroscopicPitRun[] = [];
  let pitCount = 0;
  let landCount = 0;
  let totalBits = cipherBytes.length * 8;
  let isPit = (cipherBytes[0] ?? 0) % 2 === 1;

  const bits: string[] = [];
  const asciiGroove: string[] = [];

  for (let i = 0; i < sampleLimit; i++) {
    const byte = cipherBytes[i] ?? 0;
    for (let b = 7; b >= 0; b--) {
      const bit = (byte >> b) & 1;
      bits.push(bit === 1 ? '1' : '0');
    }
    // Derive two EFM-like 3T..11T runs from high and low nibbles
    const highNibble = (byte >> 4) & 0x0f;
    const lowNibble = byte & 0x0f;
    const lenA = 3 + (highNibble % 9); // 3T..11T
    const lenB = 3 + (lowNibble % 9);

    for (const runT of [lenA, lenB]) {
      const lengthUm = Number((runT * spec.minPitLengthUm).toFixed(3));
      runs.push({isPit, lengthT: runT, lengthUm});
      if (isPit) {
        pitCount += runT;
        asciiGroove.push('▄'.repeat(Math.min(runT, 4)));
      } else {
        landCount += runT;
        asciiGroove.push('▀'.repeat(Math.min(runT, 4)));
      }
      isPit = !isPit;
    }
  }

  if (totalBits === 0) {
    totalBits = 8;
    runs.push({isPit: true, lengthT: 3, lengthUm: spec.minPitLengthUm * 3});
    pitCount = 3;
    landCount = 3;
  }

  const totalRunT = Math.max(1, pitCount + landCount);
  const pitDensityRatio = Number((pitCount / totalRunT).toFixed(4));

  const spiralStartTrack = 12 + layerIndex * 3 + fileOrderIndex * 11;
  const trackSpan = Math.max(4, Math.min(28, Math.ceil(cipherBytes.length / 48)));
  const spiralEndTrack = spiralStartTrack + trackSpan;
  const angularStartDeg = (fileOrderIndex * 67 + layerIndex * 41) % 360;
  const angularSweepDeg = Math.max(
    24,
    Math.min(285, 28 + Math.round((cipherBytes.length % 4096) / 16)),
  );

  return {
    totalBits,
    pitCount,
    landCount,
    pitDensityRatio,
    spiralStartTrack,
    spiralEndTrack,
    angularStartDeg,
    angularSweepDeg,
    runs: runs.slice(0, 128),
    binaryPreview: bits.slice(0, 96).join(''),
    pitAsciiPreview: asciiGroove.slice(0, 48).join(''),
  };
}

const IMAGE_MAGIC = [0x4d, 0x53, 0x4d, 0x44, 0x00, 0x02, 0x00, 0x00]; // "MSMD\0\x02\0\0"

function computeFnv1a32(data: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of data) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Serializes an encrypted SmdDiskArchive into a binary, 2048-byte sector-padded
 * optical disk image (.smdr / .smdrw / .smdrom / .smdx / .smdiso).
 */
export function serializeDiskImage(disk: SmdDiskArchive): Uint8Array {
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(JSON.stringify(disk));
  const checksum = computeFnv1a32(payloadBytes);

  // Header: 8 bytes magic + 4 bytes payload length + 4 bytes checksum = 16 bytes
  const rawLength = 16 + payloadBytes.length;
  const sectorSize = 2048;
  const alignedLength = Math.ceil(rawLength / sectorSize) * sectorSize;

  const out = new Uint8Array(alignedLength);
  out.set(IMAGE_MAGIC, 0);

  const view = new DataView(out.buffer);
  view.setUint32(8, payloadBytes.length, false);
  view.setUint32(12, checksum, false);
  out.set(payloadBytes, 16);

  return out;
}

/**
 * Parses a binary .smd* optical disk image container or raw JSON archive export
 * and verifies magic header + FNV-1a integrity checksum.
 */
export function parseDiskImage(bytes: Uint8Array): SmdDiskArchive {
  if (bytes.length < 16) {
    throw new Error('Invalid SegmentialDisk image: file is too small.');
  }

  // Check binary MSMD header first
  const isBinaryMagic = IMAGE_MAGIC.every((b, idx) => bytes[idx] === b);
  if (isBinaryMagic) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const payloadLength = view.getUint32(8, false);
    const expectedChecksum = view.getUint32(12, false);

    if (payloadLength === 0 || 16 + payloadLength > bytes.length) {
      throw new Error('Corrupted SegmentialDisk sector length header.');
    }

    const payloadBytes = bytes.slice(16, 16 + payloadLength);
    const actualChecksum = computeFnv1a32(payloadBytes);
    if (actualChecksum !== expectedChecksum) {
      throw new Error(
        'Disk image integrity check failed (FNV-1a sector checksum mismatch).',
      );
    }

    const parsed = JSON.parse(new TextDecoder().decode(payloadBytes)) as SmdDiskArchive;
    if (parsed.magic !== 'MSMD') {
      throw new Error('Invalid Mahigo SegmentialDisk manifest.');
    }
    return parsed;
  }

  // Fallback: raw JSON manifest
  const text = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(text) as SmdDiskArchive;
  if (parsed.magic !== 'MSMD' || !Array.isArray(parsed.files)) {
    throw new Error('Unrecognized disk file format. Expected a Mahigo SmD image.');
  }
  return parsed;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
