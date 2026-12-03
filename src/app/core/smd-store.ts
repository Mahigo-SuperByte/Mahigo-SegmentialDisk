import {isPlatformBrowser} from '@angular/common';
import {computed, inject, Injectable, PLATFORM_ID, signal} from '@angular/core';
import {
  createEncryptedDiskArchive,
  encryptFileEntry,
  generateLaserKey,
  parseLaserKeyText,
  randomBytes,
  bytesToHex,
  serializeLaserKey,
  unlockEncryptedDiskArchive,
} from './smd-crypto';
import {
  assertCanAddFile,
  assertCanDeleteFile,
  assertCanEditFile,
  createDefaultLayers,
  createNextLayer,
  getBrandSpec,
  parseDiskImage,
  serializeDiskImage,
} from './smd-format';
import {
  loadActiveAccountSessionFromIndexedDb,
  loadVaultFromIndexedDb,
  loginAccountInIndexedDb,
  registerAccountInIndexedDb,
  saveAccountVaultInIndexedDb,
  saveActiveAccountSessionInIndexedDb,
  saveVaultToIndexedDb,
} from './smd-indexeddb';
import {
  BabyRayLang,
  DecryptedSmdFile,
  LaserKey,
  SmdDiskArchive,
  SmdSubBrand,
} from './smd-types';

const LEGACY_DISKS_KEY = 'mahigo_smd_disks_v3';
const LEGACY_KEYS_KEY = 'mahigo_smd_laserkeys_v3';

export interface SmdAccountUser {
  uid: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export type AccountSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface MountedSession {
  vmk: CryptoKey;
  laserKey: LaserKey;
  decryptedFiles: DecryptedSmdFile[];
}

export interface DemoUnlockHint {
  diskId: string;
  password: string;
  keyId: string;
}

export const DEMO_UNLOCK_HINTS: Record<string, DemoUnlockHint> = {
  'smd-demo-alpha': {
    diskId: 'smd-demo-alpha',
    password: 'mahigo-alpha-2026',
    keyId: 'LK-380NM-DEMO01',
  },
  'smd-demo-rw': {
    diskId: 'smd-demo-rw',
    password: 'rewrite-cobalt-450',
    keyId: 'LK-450NM-DEMO02',
  },
  'smd-demo-r': {
    diskId: 'smd-demo-r',
    password: 'writeonce-violet-405',
    keyId: 'LK-405NM-DEMO03',
  },
  'smd-demo-rom': {
    diskId: 'smd-demo-rom',
    password: 'master-pressed-532',
    keyId: 'LK-532NM-DEMO04',
  },
  'smd-demo-g': {
    diskId: 'smd-demo-g',
    password: 'sabee-game-x86',
    keyId: 'LK-405NM-GAME05',
  },
  'smd-demo-babyray': {
    diskId: 'smd-demo-babyray',
    password: 'babyray-trilang-445',
    keyId: 'LK-445NM-BABY06',
  },
};

export type WorkspaceView = 'workbench' | 'vault' | 'specs';

@Injectable({providedIn: 'root'})
export class SmdStore {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  readonly activeView = signal<WorkspaceView>('workbench');
  readonly highlightedKeyId = signal<string | null>(null);
  readonly disks = signal<SmdDiskArchive[]>([]);
  readonly laserKeys = signal<LaserKey[]>([]);
  readonly activeDiskId = signal<string | null>(null);
  readonly mountedMap = signal<Record<string, MountedSession>>({});
  readonly selectedLayerIndex = signal<number | 'all'>('all');
  readonly selectedFileId = signal<string | null>(null);
  readonly babyRayLanguage = signal<BabyRayLang>('en');
  readonly busyMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly noticeMessage = signal<string | null>(null);
  readonly initialized = signal<boolean>(false);

  // Storage & Account Auth Signals (Token held strictly in JS memory)
  readonly currentUser = signal<SmdAccountUser | null>(null);
  readonly isSignedIn = computed(() => this.currentUser() !== null);
  readonly showAuthModal = signal<boolean>(false);
  readonly authBusy = signal<boolean>(false);
  readonly authError = signal<string | null>(null);
  readonly indexedDbActive = signal<boolean>(
    this.isBrowser && typeof indexedDB !== 'undefined',
  );
  readonly accountSyncStatus = signal<AccountSyncStatus>('idle');
  readonly lastSavedAt = signal<string | null>(null);
  private authToken: string | null = null;
  private accountBackendMode: 'server' | 'indexeddb' = 'server';

  readonly activeDisk = computed<SmdDiskArchive | null>(() => {
    const id = this.activeDiskId();
    return this.disks().find((d) => d.id === id) ?? null;
  });

  readonly activeSession = computed<MountedSession | null>(() => {
    const id = this.activeDiskId();
    if (!id) return null;
    return this.mountedMap()[id] ?? null;
  });

  readonly activeBrandSpec = computed(() => {
    const disk = this.activeDisk();
    return disk ? getBrandSpec(disk.subBrand) : null;
  });

  readonly visibleFiles = computed<DecryptedSmdFile[]>(() => {
    const session = this.activeSession();
    if (!session) return [];
    const layer = this.selectedLayerIndex();
    if (layer === 'all') return session.decryptedFiles;
    return session.decryptedFiles.filter((f) => f.layerIndex === layer);
  });

  readonly selectedFile = computed<DecryptedSmdFile | null>(() => {
    const session = this.activeSession();
    if (!session) return null;
    const id = this.selectedFileId();
    return (
      session.decryptedFiles.find((f) => f.id === id) ??
      this.visibleFiles()[0] ??
      null
    );
  });

  async init(): Promise<void> {
    if (!this.isBrowser || this.initialized()) {
      return;
    }

    try {
      const idbVault = await loadVaultFromIndexedDb();
      if (idbVault && idbVault.disks.length > 0) {
        const enrichedKeys = this.enrichDemoKeyRecovery(
          idbVault.laserKeys,
          idbVault.disks,
        );
        this.disks.set(idbVault.disks);
        this.laserKeys.set(enrichedKeys);
        this.indexedDbActive.set(true);
        const preferred =
          idbVault.disks.find((d) => !DEMO_UNLOCK_HINTS[d.id]) ??
          idbVault.disks.find((d) => d.id === 'smd-demo-alpha') ??
          idbVault.disks[0];
        this.activeDiskId.set(preferred.id);
        await this.tryAutoMountInitialSample(preferred, enrichedKeys);
        await this.restoreAccountSession();
        this.initialized.set(true);
        return;
      }

      const rawDisks = localStorage.getItem(LEGACY_DISKS_KEY);
      const rawKeys = localStorage.getItem(LEGACY_KEYS_KEY);

      if (rawDisks && rawKeys) {
        const parsedDisks = JSON.parse(rawDisks) as SmdDiskArchive[];
        const parsedKeys = JSON.parse(rawKeys) as LaserKey[];
        if (Array.isArray(parsedDisks) && parsedDisks.length > 0) {
          const enrichedKeys = this.enrichDemoKeyRecovery(
            Array.isArray(parsedKeys) ? parsedKeys : [],
            parsedDisks,
          );
          this.disks.set(parsedDisks);
          this.laserKeys.set(enrichedKeys);
          const migrated = await saveVaultToIndexedDb(parsedDisks, enrichedKeys);
          if (migrated) {
            this.indexedDbActive.set(true);
            this.lastSavedAt.set(new Date().toISOString());
          }
          const preferred =
            parsedDisks.find((d) => !DEMO_UNLOCK_HINTS[d.id]) ??
            parsedDisks.find((d) => d.id === 'smd-demo-alpha') ??
            parsedDisks[0];
          this.activeDiskId.set(preferred.id);
          await this.tryAutoMountInitialSample(preferred, enrichedKeys);
          await this.restoreAccountSession();
          this.initialized.set(true);
          return;
        }
      }

      await this.seedSampleArchiveMedia();
      await this.restoreAccountSession();
      this.initialized.set(true);
    } catch {
      await this.seedSampleArchiveMedia();
      await this.restoreAccountSession().catch(() => undefined);
      this.initialized.set(true);
    }
  }

  private async restoreAccountSession(): Promise<void> {
    if (!this.isBrowser) return;

    let tryIndexedDbSession = false;
    try {
      const meRes = await fetch('/api/auth/me', {
        method: 'GET',
        credentials: 'same-origin',
      });

      if (this.isStaticFallbackNeeded(meRes)) {
        tryIndexedDbSession = true;
      } else if (meRes.ok) {
        const meData = (await meRes.json()) as {
          authenticated?: boolean;
          user?: SmdAccountUser | null;
        };
        if (meData.authenticated && meData.user) {
          this.accountBackendMode = 'server';
          this.currentUser.set(meData.user);

          const vaultRes = await fetch('/api/account/vault', {
            method: 'GET',
            credentials: 'same-origin',
          });
          if (vaultRes.ok && this.isJsonResponse(vaultRes)) {
            const vault = (await vaultRes.json()) as {
              disks?: SmdDiskArchive[];
              laserKeys?: LaserKey[];
            };
            await this.mergeVaultAndSelect(
              Array.isArray(vault.disks) ? vault.disks : [],
              Array.isArray(vault.laserKeys) ? vault.laserKeys : [],
            );
            await this.syncDisksToAccount(false);
          }
        }
        return;
      } else {
        return;
      }
    } catch {
      tryIndexedDbSession = true;
    }

    if (tryIndexedDbSession) {
      try {
        const localSession = await loadActiveAccountSessionFromIndexedDb();
        if (!localSession) return;
        this.accountBackendMode = 'indexeddb';
        this.currentUser.set(localSession.user);
        await this.mergeVaultAndSelect(
          localSession.disks,
          localSession.laserKeys,
        );
        await this.syncDisksToAccount(false);
      } catch {
        // Ignore IndexedDB session restore failures cleanly
      }
    }
  }

  private enrichDemoKeyRecovery(
    keys: LaserKey[],
    disks: SmdDiskArchive[],
  ): LaserKey[] {
    return keys.map((k) => {
      if (k.volumePasswordRecovery) return k;
      const linkedDisk = disks.find(
        (d) => d.requiredKeyFingerprint === k.fingerprint,
      );
      const hint = linkedDisk ? DEMO_UNLOCK_HINTS[linkedDisk.id] : undefined;
      if (!linkedDisk || !hint) return k;
      return {
        ...k,
        linkedVolumeLabel: k.linkedVolumeLabel ?? linkedDisk.volumeLabel,
        volumePasswordRecovery: hint.password,
      };
    });
  }

  private async tryAutoMountInitialSample(
    firstDisk: SmdDiskArchive,
    keys: LaserKey[],
  ): Promise<void> {
    const hint = DEMO_UNLOCK_HINTS[firstDisk.id];
    if (!hint) return;
    const matchingKey = keys.find(
      (k) => k.fingerprint === firstDisk.requiredKeyFingerprint,
    );
    if (!matchingKey) return;
    try {
      const unlocked = await unlockEncryptedDiskArchive(
        firstDisk,
        hint.password,
        matchingKey,
      );
      this.mountedMap.update((m) => ({
        ...m,
        [firstDisk.id]: {
          vmk: unlocked.vmk,
          laserKey: matchingKey,
          decryptedFiles: unlocked.decryptedFiles,
        },
      }));
      this.selectedFileId.set(unlocked.decryptedFiles[0]?.id ?? null);
    } catch {
      // Leave locked if user changed password
    }
  }

  private async seedSampleArchiveMedia(): Promise<void> {
    const enc = new TextEncoder();

    const keyAlpha = await generateLaserKey({
      label: 'Alpha Deep-UV Reference Key',
      wavelengthNm: 380,
      polarizationDeg: 45,
      deterministicSeed: 'mahigo-alpha-seed-380',
      linkedVolumeLabel: 'MAHIGO_HOLO_STACK_01',
      volumePasswordRecovery: DEMO_UNLOCK_HINTS['smd-demo-alpha'].password,
    });
    const keyRw = await generateLaserKey({
      label: 'Cobalt ReWritable Lab Key',
      wavelengthNm: 450,
      polarizationDeg: 90,
      deterministicSeed: 'mahigo-rw-seed-450',
      linkedVolumeLabel: 'REWRITE_WORKBENCH_RW',
      volumePasswordRecovery: DEMO_UNLOCK_HINTS['smd-demo-rw'].password,
    });
    const keyR = await generateLaserKey({
      label: 'Violet Write-Once Archival Key',
      wavelengthNm: 405,
      polarizationDeg: 30,
      deterministicSeed: 'mahigo-r-seed-405',
      linkedVolumeLabel: 'COLD_AUDIT_LEDGER_R',
      volumePasswordRecovery: DEMO_UNLOCK_HINTS['smd-demo-r'].password,
    });
    const keyRom = await generateLaserKey({
      label: 'Green Pressed-Master ROM Key',
      wavelengthNm: 532,
      polarizationDeg: 0,
      deterministicSeed: 'mahigo-rom-seed-532',
      linkedVolumeLabel: 'MASTER_FIRMWARE_ROM',
      volumePasswordRecovery: DEMO_UNLOCK_HINTS['smd-demo-rom'].password,
    });
    const keyGame = await generateLaserKey({
      label: 'SmD-G Console Optical Key',
      wavelengthNm: 405,
      polarizationDeg: 60,
      deterministicSeed: 'mahigo-game-seed-405',
      linkedVolumeLabel: 'ORBITAL_STRIKER_G',
      volumePasswordRecovery: DEMO_UNLOCK_HINTS['smd-demo-g'].password,
    });
    const keyBabyRay = await generateLaserKey({
      label: 'Baby-ray 8cm Bilingual Key',
      wavelengthNm: 445,
      polarizationDeg: 15,
      deterministicSeed: 'mahigo-babyray-seed-445',
      linkedVolumeLabel: 'BABY_RAY_TALES_01',
      volumePasswordRecovery: DEMO_UNLOCK_HINTS['smd-demo-babyray'].password,
    });

    const alpha = await createEncryptedDiskArchive({
      id: 'smd-demo-alpha',
      volumeLabel: 'MAHIGO_HOLO_STACK_01',
      subBrand: 'SmD-X',
      publisher: 'Mahigo Optical Research',
      description:
        'Multi-layered holographic archive demonstrating unbounded plane stacking and per-file AES-256-GCM wrapped keys.',
      password: DEMO_UNLOCK_HINTS['smd-demo-alpha'].password,
      laserKey: keyAlpha,
      kdfIterations: 10000,
      layers: createDefaultLayers('SmD-X', 4),
      initialFiles: [
        {
          name: 'holographic-architecture.md',
          mimeType: 'text/markdown',
          layerIndex: 0,
          notes: 'Core optical stacking specification',
          contentBytes: enc.encode(
            `# Mahigo SegmentialDisk (SmD-X)\n\nEach holographic plane sits at an 18.4 um focal offset.\nEvery stored file is encrypted using a unique 256-bit File Encryption Key (FEK) wrapped by the Volume Master Key (derived from Password + LaserKey).\n\nCiphertext bits are modulated into EFM-like 3T-11T microscopic pits and lands along the spiral track.`,
          ),
        },
        {
          name: 'layer-calibration.json',
          mimeType: 'application/json',
          layerIndex: 1,
          notes: 'Focal plane Z-offset calibration table',
          contentBytes: enc.encode(
            JSON.stringify(
              {
                format: 'SmD-X',
                wavelengthNm: 380,
                planes: [
                  {layer: 0, depthUm: 12.5, numericalAperture: 0.85},
                  {layer: 1, depthUm: 30.9, numericalAperture: 0.87},
                  {layer: 2, depthUm: 49.3, numericalAperture: 0.89},
                  {layer: 3, depthUm: 67.7, numericalAperture: 0.91},
                ],
              },
              null,
              2,
            ),
          ),
        },
        {
          name: 'pit-density-telemetry.csv',
          mimeType: 'text/csv',
          layerIndex: 2,
          notes: 'Track sector EFM modulation metrics',
          contentBytes: enc.encode(
            'track,layer,pit_length_um,track_pitch_um,ber_rate\n12,0,0.140,0.280,1.2e-12\n28,1,0.140,0.280,1.4e-12\n44,2,0.140,0.280,1.6e-12\n61,3,0.140,0.280,1.8e-12\n',
          ),
        },
        {
          name: 'optical-aperture.svg',
          mimeType: 'image/svg+xml',
          layerIndex: 3,
          notes: 'Collimator beam alignment schematic',
          contentBytes: enc.encode(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="46" fill="none" stroke="#0284c7" stroke-width="2"/><circle cx="60" cy="60" r="18" fill="none" stroke="#0ea5e9" stroke-width="1.5"/><line x1="60" y1="6" x2="60" y2="114" stroke="#64748b" stroke-width="1"/></svg>',
          ),
        },
      ],
    });

    const rwDisk = await createEncryptedDiskArchive({
      id: 'smd-demo-rw',
      volumeLabel: 'REWRITE_WORKBENCH_RW',
      subBrand: 'SmD-RW',
      publisher: 'Phase-Change Engineering',
      description:
        'Rewritable SmD-RW volume for active asset editing, deletion, and phase-change sector reclamation.',
      password: DEMO_UNLOCK_HINTS['smd-demo-rw'].password,
      laserKey: keyRw,
      kdfIterations: 10000,
      initialFiles: [
        {
          name: 'scratchpad-notes.txt',
          mimeType: 'text/plain',
          layerIndex: 0,
          notes: 'Editable phase-change text buffer',
          contentBytes: enc.encode(
            'SmD-RW Phase-Change Volume\nYou can edit this text file, rename it, move it across layers, or delete it cleanly.',
          ),
        },
        {
          name: 'sector-allocation.json',
          mimeType: 'application/json',
          layerIndex: 1,
          notes: 'Layer 1 allocation record',
          contentBytes: enc.encode(
            '{"mode":"rewritable","ecc":"Reed-Solomon-Holo","layers":2}\n',
          ),
        },
      ],
    });

    const rDisk = await createEncryptedDiskArchive({
      id: 'smd-demo-r',
      volumeLabel: 'COLD_AUDIT_LEDGER_R',
      subBrand: 'SmD-R',
      publisher: 'Compliance Vault Division',
      description:
        'Write-once SmD-R disk. Layer L0 is finalized and immutable; Layer L1 accepts new appendable sessions.',
      password: DEMO_UNLOCK_HINTS['smd-demo-r'].password,
      laserKey: keyR,
      kdfIterations: 10000,
      initialFiles: [
        {
          name: 'finalized-audit-2026.txt',
          mimeType: 'text/plain',
          layerIndex: 0,
          finalized: true,
          notes: 'Sealed Layer L0 record (immutable)',
          contentBytes: enc.encode(
            'AUDIT RECORD #2026-01\nBurned to SmD-R Layer L0. Editing and deletion are permanently locked by write-once dye-pit rules.',
          ),
        },
        {
          name: 'open-session-log.txt',
          mimeType: 'text/plain',
          layerIndex: 1,
          finalized: false,
          notes: 'Open Layer L1 session',
          contentBytes: enc.encode(
            'Appendable session active on Layer L1. Additional files can still be burned onto L1 or new layers.',
          ),
        },
      ],
    });

    const romDisk = await createEncryptedDiskArchive({
      id: 'smd-demo-rom',
      volumeLabel: 'MASTER_FIRMWARE_ROM',
      subBrand: 'SmD-ROM',
      publisher: 'Mahigo Press Plant',
      description:
        'Factory-pressed SmD-ROM optical master. Strictly read-only; clone to SmD-RW to branch or edit.',
      password: DEMO_UNLOCK_HINTS['smd-demo-rom'].password,
      laserKey: keyRom,
      kdfIterations: 10000,
      initialFiles: [
        {
          name: 'pickup-firmware-v4.conf',
          mimeType: 'text/plain',
          layerIndex: 0,
          finalized: true,
          notes: 'Pressed master calibration profile',
          contentBytes: enc.encode(
            'SERVO_GAIN=0.942\nFOCUS_LOCK_NM=532\nPOLARIZATION_DEG=0\nREAD_ONLY_SEAL=TRUE\n',
          ),
        },
        {
          name: 'license-and-checksums.txt',
          mimeType: 'text/plain',
          layerIndex: 1,
          finalized: true,
          notes: 'Distribution verification manifest',
          contentBytes: enc.encode(
            'Pressed SmD-ROM Master Distribution.\nAll sectors verified with per-file AES-256-GCM authentication tags.',
          ),
        },
      ],
    });

    const gameDisk = await createEncryptedDiskArchive({
      id: 'smd-demo-g',
      volumeLabel: 'ORBITAL_STRIKER_G',
      subBrand: 'SmD-G',
      publisher: 'Mahigo Interactive 32X',
      description:
        '32-bit custom x86 optical game disc. Game Metadata, Assets, JS Code, and Functions are sealed with SegmentaryBinaryEncryption (Sabee).',
      password: DEMO_UNLOCK_HINTS['smd-demo-g'].password,
      laserKey: keyGame,
      kdfIterations: 10000,
      initialFiles: [
        {
          name: 'game-metadata.json',
          mimeType: 'application/json',
          layerIndex: 0,
          finalized: true,
          notes: 'Sabee-encrypted game disc header',
          contentBytes: enc.encode(
            JSON.stringify(
              {
                discId: 'MSMD-G-3201',
                title: 'Orbital Striker 32X',
                subtitle: 'Holographic Corridor Interceptor',
                publisher: 'Mahigo Interactive',
                cpuArch: '32-bit Custom x86 (x86-SmD32)',
                defaultMode: '3D',
                frameRateTarget: 60,
              },
              null,
              2,
            ),
          ),
        },
        {
          name: 'game-assets.json',
          mimeType: 'application/json',
          layerIndex: 1,
          finalized: true,
          notes: 'Sabee-encrypted 3D/2D palette & starfield assets',
          contentBytes: enc.encode(
            JSON.stringify(
              {
                shipColor: '#38bdf8',
                targetColor: '#f59e0b',
                gridColor: '#1e293b',
                horizonColor: '#0284c7',
                starCount: 64,
                tunnelDepth: 10,
              },
              null,
              2,
            ),
          ),
        },
        {
          name: 'game-code.js',
          mimeType: 'application/javascript',
          layerIndex: 2,
          finalized: true,
          notes: 'Sabee-encrypted JS game runtime modules for x86-SmD32',
          contentBytes: enc.encode(
            `// SmD-G Parsed JS Game Engine (x86-SmD32)\nfunction bootOpticalDisc(laserKey) {\n  return { verified: Boolean(laserKey), cpu: '32-bit Custom x86' };\n}\n\nfunction stepWavePhysics(dt, playerVec, entities) {\n  return entities.map((e) => ({ ...e, z: e.z - dt * 2.2 }));\n}\n\nfunction projectPerspective3D(x, y, z, width, height) {\n  const scale = 1 / Math.max(0.25, z);\n  return { sx: width * 0.5 + x * width * 0.6 * scale, sy: height * 0.5 - y * height * 0.6 * scale };\n}\n`,
          ),
        },
        {
          name: 'game-functions.json',
          mimeType: 'application/json',
          layerIndex: 2,
          finalized: true,
          notes: 'Sabee-encrypted 32-bit x86 microcode & physics table',
          contentBytes: enc.encode(
            JSON.stringify(
              {
                playerSpeed: 1.5,
                laserCooldownMs: 140,
                targetSpawnRate: 1.0,
                scorePerHit: 100,
                shieldMax: 5,
                x86Microcode: [
                  'MOV32 EAX, 0x00401000',
                  'ADD32 EAX, ECX',
                  'XOR32 EDI, 0x5A',
                  'SHL32 EBX, 1',
                  'CMP32 EAX, ECX',
                ],
              },
              null,
              2,
            ),
          ),
        },
      ],
    });

    const babyRayDisk = await createEncryptedDiskArchive({
      id: 'smd-demo-babyray',
      volumeLabel: 'BABY_RAY_TALES_01',
      subBrand: 'Baby-ray',
      publisher: 'Mahigo Mini Optical Media',
      description:
        '8cm GameCube-style Baby-ray Disc storing trilingual Japanese (日本語), Bengali (বাংলা), and English media & story archives.',
      password: DEMO_UNLOCK_HINTS['smd-demo-babyray'].password,
      laserKey: keyBabyRay,
      kdfIterations: 10000,
      initialFiles: [
        {
          name: 'trilingual-storybook.json',
          mimeType: 'application/json',
          layerIndex: 0,
          notes: 'Japanese / Bengali / English bilingual mini-disc localization',
          contentBytes: enc.encode(
            JSON.stringify(
              {
                format: 'Baby-ray Disc (8cm Mini Optical)',
                translations: {
                  en: {
                    title: 'Lantern Over the Starlight Bay',
                    subtitle: '8cm Mini Optical Archive Edition',
                    body: 'Every Baby-ray mini disc carries Japanese, Bengali, and English stories alongside encrypted images, video clips, and documents.',
                  },
                  ja: {
                    title: '星光湾のランタン',
                    subtitle: '8cm ミニ光ディスク 多言語エディション',
                    body: 'ベイビーレイ・ミニディスクは、日本語・ベンガル語・英語の物語と暗号化された画像や映像を安全に保存します。',
                  },
                  bn: {
                    title: 'তারার উপসাগরের লণ্ঠন',
                    subtitle: '৮ সেমি মিনি অপটিক্যাল আর্কাইভ সংস্করণ',
                    body: 'প্রতিটি বেবি-রে মিনি ডিস্কে জাপানি, বাংলা এবং ইংরেজি ভাষার গল্প ও এনক্রিপ্ট করা ছবি এবং ভিডিও সংরক্ষিত থাকে।',
                  },
                },
              },
              null,
              2,
            ),
          ),
        },
        {
          name: 'babyray-disc-artwork.svg',
          mimeType: 'image/svg+xml',
          layerIndex: 1,
          notes: '8cm Baby-ray cover optical artwork',
          contentBytes: enc.encode(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><rect width="240" height="240" rx="20" fill="#0f172a"/><circle cx="120" cy="120" r="88" fill="#1e293b" stroke="#38bdf8" stroke-width="3"/><circle cx="120" cy="120" r="56" fill="none" stroke="#0ea5e9" stroke-dasharray="8 6" stroke-width="2"/><circle cx="120" cy="120" r="24" fill="#0f172a" stroke="#94a3b8" stroke-width="2"/><text x="120" y="54" text-anchor="middle" fill="#e2e8f0" font-family="sans-serif" font-size="13" font-weight="bold">Baby-ray 8cm</text><text x="120" y="196" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-size="11">日本語 · বাংলা · EN</text></svg>',
          ),
        },
      ],
    });

    const seededDisks = [
      alpha.disk,
      gameDisk.disk,
      babyRayDisk.disk,
      rwDisk.disk,
      rDisk.disk,
      romDisk.disk,
    ];
    const seededKeys = [
      keyAlpha,
      keyGame,
      keyBabyRay,
      keyRw,
      keyR,
      keyRom,
    ];

    this.disks.set(seededDisks);
    this.laserKeys.set(seededKeys);
    this.activeDiskId.set(alpha.disk.id);
    this.mountedMap.set({
      [alpha.disk.id]: {
        vmk: alpha.vmk,
        laserKey: keyAlpha,
        decryptedFiles: alpha.decryptedFiles,
      },
    });
    this.selectedFileId.set(alpha.decryptedFiles[0]?.id ?? null);
    await this.persistNow();
  }

  private persist(): void {
    void this.persistNow();
  }

  private async persistNow(): Promise<void> {
    if (!this.isBrowser) return;
    const currentDisks = this.disks();
    const currentKeys = this.laserKeys();

    try {
      const ok = await saveVaultToIndexedDb(currentDisks, currentKeys);
      if (ok) {
        this.indexedDbActive.set(true);
        this.lastSavedAt.set(new Date().toISOString());
      }
    } catch {
      // IndexedDB blocked in private contexts; ignore gracefully
    }

    if (this.currentUser()) {
      await this.syncDisksToAccount(false);
    }
  }

  openAuthModal(): void {
    this.authError.set(null);
    this.showAuthModal.set(true);
  }

  closeAuthModal(): void {
    this.authError.set(null);
    this.showAuthModal.set(false);
  }

  private isJsonResponse(res: Response): boolean {
    const contentType = res.headers.get('content-type') ?? '';
    return contentType.toLowerCase().includes('application/json');
  }

  private isStaticFallbackNeeded(res: Response): boolean {
    return (
      res.status === 404 ||
      res.status === 405 ||
      res.status === 501 ||
      !this.isJsonResponse(res)
    );
  }

  private async mergeVaultAndSelect(
    serverDisks: SmdDiskArchive[],
    serverKeys: LaserKey[],
  ): Promise<void> {
    const mergedDiskMap = new Map<string, SmdDiskArchive>();
    for (const d of this.disks()) {
      mergedDiskMap.set(d.id, d);
    }
    for (const sd of serverDisks) {
      const localMatch = mergedDiskMap.get(sd.id);
      if (
        !localMatch ||
        new Date(sd.updatedAt).getTime() >=
          new Date(localMatch.updatedAt).getTime()
      ) {
        mergedDiskMap.set(sd.id, sd);
      }
    }
    const mergedDisks = Array.from(mergedDiskMap.values()).sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
    );

    const mergedKeyMap = new Map<string, LaserKey>();
    for (const k of this.laserKeys()) {
      mergedKeyMap.set(k.fingerprint, k);
    }
    for (const sk of serverKeys) {
      if (!mergedKeyMap.has(sk.fingerprint)) {
        mergedKeyMap.set(sk.fingerprint, sk);
      }
    }
    const mergedKeys = this.enrichDemoKeyRecovery(
      Array.from(mergedKeyMap.values()),
      mergedDisks,
    );

    this.disks.set(mergedDisks);
    this.laserKeys.set(mergedKeys);

    const latestUserDisk = mergedDisks.find((d) => !DEMO_UNLOCK_HINTS[d.id]);
    if (latestUserDisk) {
      this.activeDiskId.set(latestUserDisk.id);
      this.selectedFileId.set(
        this.mountedMap()[latestUserDisk.id]?.decryptedFiles[0]?.id ?? null,
      );
    } else if (
      mergedDisks.length > 0 &&
      !mergedDisks.some((d) => d.id === this.activeDiskId())
    ) {
      this.activeDiskId.set(mergedDisks[0].id);
    }

    await saveVaultToIndexedDb(mergedDisks, mergedKeys).catch(() => false);
  }

  async registerAccount(params: {
    email: string;
    displayName: string;
    password: string;
  }): Promise<boolean> {
    if (!this.isBrowser) return false;
    this.authError.set(null);
    this.authBusy.set(true);
    try {
      let useLocalFallback = false;
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(params),
        });

        if (this.isStaticFallbackNeeded(res)) {
          useLocalFallback = true;
        } else {
          const data = (await res.json()) as {
            user?: SmdAccountUser;
            token?: string;
            error?: string;
          };
          if (!res.ok || !data.user || !data.token) {
            this.authError.set(data.error ?? 'Failed to create account.');
            return false;
          }

          this.accountBackendMode = 'server';
          this.authToken = data.token;
          this.currentUser.set(data.user);
          this.showAuthModal.set(false);

          await this.syncDisksToAccount(false);
          this.noticeMessage.set(
            `Signed in as ${data.user.displayName}. New and existing disks automatically save to your Account and IndexedDB.`,
          );
          return true;
        }
      } catch {
        useLocalFallback = true;
      }

      if (useLocalFallback) {
        const user = await registerAccountInIndexedDb(params);
        this.accountBackendMode = 'indexeddb';
        this.authToken = null;
        this.currentUser.set(user);
        this.showAuthModal.set(false);

        await saveActiveAccountSessionInIndexedDb(user).catch(() => undefined);
        await this.syncDisksToAccount(false);
        this.noticeMessage.set(
          `Signed in as ${user.displayName}. Account and disks are saved automatically in IndexedDB.`,
        );
        return true;
      }
      return false;
    } catch (err) {
      this.authError.set(
        err instanceof Error
          ? err.message
          : 'Unable to create account. Please retry.',
      );
      return false;
    } finally {
      this.authBusy.set(false);
    }
  }

  async loginAccount(params: {
    email: string;
    password: string;
  }): Promise<boolean> {
    if (!this.isBrowser) return false;
    this.authError.set(null);
    this.authBusy.set(true);
    try {
      let useLocalFallback = false;
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(params),
        });

        if (this.isStaticFallbackNeeded(res)) {
          useLocalFallback = true;
        } else {
          const data = (await res.json()) as {
            user?: SmdAccountUser;
            token?: string;
            error?: string;
          };
          if (!res.ok || !data.user || !data.token) {
            this.authError.set(data.error ?? 'Invalid email or password.');
            return false;
          }

          this.accountBackendMode = 'server';
          this.authToken = data.token;
          this.currentUser.set(data.user);

          const vaultRes = await fetch('/api/account/vault', {
            credentials: 'same-origin',
            headers: {Authorization: `Bearer ${data.token}`},
          });
          if (vaultRes.ok && this.isJsonResponse(vaultRes)) {
            const vault = (await vaultRes.json()) as {
              disks?: SmdDiskArchive[];
              laserKeys?: LaserKey[];
            };
            await this.mergeVaultAndSelect(
              Array.isArray(vault.disks) ? vault.disks : [],
              Array.isArray(vault.laserKeys) ? vault.laserKeys : [],
            );
            await this.syncDisksToAccount(false);
          }

          this.showAuthModal.set(false);
          this.noticeMessage.set(
            `Signed in as ${data.user.displayName}. Synced ${this.disks().length} disks across Account and IndexedDB.`,
          );
          return true;
        }
      } catch {
        useLocalFallback = true;
      }

      if (useLocalFallback) {
        const localAuth = await loginAccountInIndexedDb(params);
        this.accountBackendMode = 'indexeddb';
        this.authToken = null;
        this.currentUser.set(localAuth.user);

        await saveActiveAccountSessionInIndexedDb(localAuth.user).catch(
          () => undefined,
        );
        await this.mergeVaultAndSelect(localAuth.disks, localAuth.laserKeys);
        await this.syncDisksToAccount(false);

        this.showAuthModal.set(false);
        this.noticeMessage.set(
          `Signed in as ${localAuth.user.displayName}. Synced ${this.disks().length} disks in IndexedDB Account storage.`,
        );
        return true;
      }
      return false;
    } catch (err) {
      this.authError.set(
        err instanceof Error ? err.message : 'Unable to sign in. Please retry.',
      );
      return false;
    } finally {
      this.authBusy.set(false);
    }
  }

  async syncDisksToAccount(explicitNotify = true): Promise<boolean> {
    if (!this.isBrowser) return false;
    const user = this.currentUser();
    if (!user) {
      if (explicitNotify) {
        this.openAuthModal();
      }
      return false;
    }

    this.accountSyncStatus.set('syncing');

    if (this.accountBackendMode === 'indexeddb') {
      try {
        const saved = await saveAccountVaultInIndexedDb(
          user.email,
          this.disks(),
          this.laserKeys(),
        );
        this.accountSyncStatus.set('synced');
        this.lastSavedAt.set(saved.updatedAt);
        if (explicitNotify) {
          this.noticeMessage.set(
            `Saved ${saved.savedDiskCount} disks and LaserKeys to ${user.email} (IndexedDB Account).`,
          );
        }
        return true;
      } catch (err) {
        this.accountSyncStatus.set('error');
        if (explicitNotify) {
          this.errorMessage.set(
            err instanceof Error
              ? err.message
              : 'Failed to save disks to IndexedDB Account.',
          );
        }
        return false;
      }
    }

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (this.authToken) {
        headers['Authorization'] = `Bearer ${this.authToken}`;
      }

      const res = await fetch('/api/account/vault', {
        method: 'PUT',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          disks: this.disks(),
          laserKeys: this.laserKeys(),
        }),
      });

      if (this.isStaticFallbackNeeded(res)) {
        this.accountSyncStatus.set('error');
        if (explicitNotify) {
          this.errorMessage.set('Account API unavailable on static host.');
        }
        return false;
      }

      if (res.status === 401) {
        this.authToken = null;
        this.currentUser.set(null);
        this.accountSyncStatus.set('idle');
        this.errorMessage.set('Your account session expired. Please sign in again.');
        return false;
      }

      if (!res.ok) {
        this.accountSyncStatus.set('error');
        if (explicitNotify) {
          const errBody = (await res.json().catch(() => ({}))) as {error?: string};
          this.errorMessage.set(errBody.error ?? 'Failed to save disks to Account.');
        }
        return false;
      }

      const data = (await res.json()) as {
        savedDiskCount?: number;
        updatedAt?: string;
      };
      this.accountSyncStatus.set('synced');
      if (data.updatedAt) {
        this.lastSavedAt.set(data.updatedAt);
      }
      if (explicitNotify) {
        this.noticeMessage.set(
          `Saved ${data.savedDiskCount ?? this.disks().length} disks and LaserKeys to ${user.email}.`,
        );
      }
      return true;
    } catch {
      this.accountSyncStatus.set('error');
      if (explicitNotify) {
        this.errorMessage.set('Network error saving disks to your Account.');
      }
      return false;
    }
  }

  signOutAccount(): void {
    this.authToken = null;
    this.accountBackendMode = 'server';
    this.currentUser.set(null);
    this.accountSyncStatus.set('idle');
    if (this.isBrowser) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      }).catch(() => undefined);
      void saveActiveAccountSessionInIndexedDb(null).catch(() => undefined);
    }
    this.noticeMessage.set(
      'Signed out of Account. Disks continue saving automatically in IndexedDB.',
    );
  }

  selectDisk(diskId: string): void {
    this.errorMessage.set(null);
    this.noticeMessage.set(null);
    this.activeDiskId.set(diskId);
    this.selectedLayerIndex.set('all');
    const session = this.mountedMap()[diskId];
    this.selectedFileId.set(session?.decryptedFiles[0]?.id ?? null);
  }

  selectLayer(layerIndex: number | 'all'): void {
    this.selectedLayerIndex.set(layerIndex);
    const visible = this.visibleFiles();
    if (visible.length > 0 && !visible.some((f) => f.id === this.selectedFileId())) {
      this.selectedFileId.set(visible[0].id);
    }
  }

  selectFile(fileId: string): void {
    this.selectedFileId.set(fileId);
    this.errorMessage.set(null);
  }

  setBabyRayLanguage(lang: BabyRayLang): void {
    this.babyRayLanguage.set(lang);
  }

  setActiveView(view: WorkspaceView): void {
    this.activeView.set(view);
    if (view !== 'vault') {
      this.highlightedKeyId.set(null);
    }
  }

  openVaultForKey(keyId: string): void {
    this.highlightedKeyId.set(keyId);
    this.activeView.set('vault');
  }

  openVolumeByKeyFingerprint(fingerprint: string): boolean {
    const target = this.disks().find((d) => d.requiredKeyFingerprint === fingerprint);
    if (!target) return false;
    this.selectDisk(target.id);
    this.activeView.set('workbench');
    this.highlightedKeyId.set(null);
    return true;
  }

  clearMessages(): void {
    this.errorMessage.set(null);
    this.noticeMessage.set(null);
  }

  async unlockDisk(
    diskId: string,
    password: string,
    laserKeyInput: LaserKey | string,
  ): Promise<boolean> {
    this.errorMessage.set(null);
    this.noticeMessage.set(null);
    const disk = this.disks().find((d) => d.id === diskId);
    if (!disk) {
      this.errorMessage.set('Selected SegmentialDisk could not be found.');
      return false;
    }

    this.busyMessage.set('Deriving Volume Master Key & verifying LaserKey phase...');
    try {
      const laserKey =
        typeof laserKeyInput === 'string'
          ? parseLaserKeyText(laserKeyInput)
          : laserKeyInput;

      const unlocked = await unlockEncryptedDiskArchive(disk, password, laserKey);

      this.mountedMap.update((m) => ({
        ...m,
        [diskId]: {
          vmk: unlocked.vmk,
          laserKey,
          decryptedFiles: unlocked.decryptedFiles,
        },
      }));

      // Save key and escrowed recovery password in vault
      const existingIdx = this.laserKeys().findIndex(
        (k) => k.fingerprint === laserKey.fingerprint,
      );
      if (existingIdx === -1) {
        this.laserKeys.update((keys) => [
          {
            ...laserKey,
            linkedVolumeLabel: disk.volumeLabel,
            volumePasswordRecovery: password,
          },
          ...keys,
        ]);
        this.persist();
      } else {
        this.laserKeys.update((keys) =>
          keys.map((k) =>
            k.fingerprint === laserKey.fingerprint
              ? {
                  ...k,
                  linkedVolumeLabel: disk.volumeLabel,
                  volumePasswordRecovery: password,
                }
              : k,
          ),
        );
        this.persist();
      }

      this.selectedLayerIndex.set('all');
      this.selectedFileId.set(unlocked.decryptedFiles[0]?.id ?? null);
      this.noticeMessage.set(
        `Mounted ${disk.volumeLabel}${disk.extension} (${unlocked.decryptedFiles.length} encrypted files verified).`,
      );
      return true;
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Unable to decrypt SegmentialDisk.',
      );
      return false;
    } finally {
      this.busyMessage.set(null);
    }
  }

  lockDisk(diskId: string): void {
    this.mountedMap.update((m) => {
      const copy = {...m};
      delete copy[diskId];
      return copy;
    });
    if (this.activeDiskId() === diskId) {
      this.selectedFileId.set(null);
    }
    this.noticeMessage.set('Disk unmounted and decrypted keys cleared from memory.');
  }

  async createDisk(params: {
    volumeLabel: string;
    subBrand: SmdSubBrand;
    publisher: string;
    description: string;
    password: string;
    existingLaserKeyId?: string;
    newLaserKeyLabel?: string;
    layerCount: number;
    seedReadme?: boolean;
  }): Promise<{disk: SmdDiskArchive; laserKey: LaserKey} | null> {
    this.errorMessage.set(null);
    this.noticeMessage.set(null);

    if (!params.password.trim()) {
      this.errorMessage.set('A disk password is required to encrypt the volume.');
      return null;
    }

    const spec = getBrandSpec(params.subBrand);
    this.busyMessage.set(`Mastering ${params.subBrand} holographic layers...`);

    try {
      let laserKey: LaserKey | undefined;
      const cleanLabel = params.volumeLabel.trim() || 'UNTITLED_SMD';
      if (params.existingLaserKeyId) {
        const found = this.laserKeys().find(
          (k) => k.keyId === params.existingLaserKeyId,
        );
        if (found) {
          laserKey = {
            ...found,
            linkedVolumeLabel: cleanLabel,
            volumePasswordRecovery: params.password,
          };
          this.laserKeys.update((list) =>
            list.map((k) => (k.fingerprint === found.fingerprint ? laserKey! : k)),
          );
        }
      }
      if (!laserKey) {
        laserKey = await generateLaserKey({
          label:
            params.newLaserKeyLabel?.trim() ||
            `${cleanLabel || 'Disk'} LaserKey`,
          wavelengthNm: spec.laserWavelengthNm,
          polarizationDeg: 45,
          linkedVolumeLabel: cleanLabel,
          volumePasswordRecovery: params.password,
        });
        this.laserKeys.update((list) => [laserKey!, ...list]);
      }

      const layers = createDefaultLayers(params.subBrand, params.layerCount);
      const enc = new TextEncoder();
      const initialFiles = params.seedReadme
        ? params.subBrand === 'SmD-G'
          ? [
              {
                name: 'game-metadata.json',
                mimeType: 'application/json',
                layerIndex: 0,
                finalized: true,
                notes: 'Sabee-encrypted game disc header',
                contentBytes: enc.encode(
                  JSON.stringify(
                    {
                      discId: `MSMD-G-${bytesToHex(randomBytes(2)).toUpperCase()}`,
                      title: params.volumeLabel,
                      subtitle: 'Custom 32-Bit x86 Optical Disc',
                      publisher: params.publisher,
                      cpuArch: '32-bit Custom x86 (x86-SmD32)',
                      defaultMode: '3D',
                      frameRateTarget: 60,
                    },
                    null,
                    2,
                  ),
                ),
              },
              {
                name: 'game-assets.json',
                mimeType: 'application/json',
                layerIndex: Math.min(1, layers.length - 1),
                finalized: true,
                notes: 'Sabee-encrypted 3D/2D vector assets',
                contentBytes: enc.encode(
                  JSON.stringify(
                    {
                      shipColor: '#38bdf8',
                      targetColor: '#f59e0b',
                      gridColor: '#1e293b',
                      horizonColor: '#0284c7',
                      starCount: 64,
                      tunnelDepth: 10,
                    },
                    null,
                    2,
                  ),
                ),
              },
              {
                name: 'game-code.js',
                mimeType: 'application/javascript',
                layerIndex: Math.min(2, layers.length - 1),
                finalized: true,
                notes: 'Sabee-encrypted JS game engine module',
                contentBytes: enc.encode(
                  `function bootOpticalDisc(laserKey) {\n  return { verified: Boolean(laserKey), cpu: '32-bit Custom x86' };\n}\nfunction stepWavePhysics(dt, playerVec, entities) {\n  return entities;\n}\n`,
                ),
              },
              {
                name: 'game-functions.json',
                mimeType: 'application/json',
                layerIndex: Math.min(2, layers.length - 1),
                finalized: true,
                notes: 'Sabee-encrypted 32-bit x86 microcode table',
                contentBytes: enc.encode(
                  JSON.stringify(
                    {
                      playerSpeed: 1.5,
                      laserCooldownMs: 140,
                      targetSpawnRate: 1.0,
                      scorePerHit: 100,
                      shieldMax: 5,
                      x86Microcode: ['MOV32 EAX, 0x00401000', 'ADD32 EAX, ECX', 'SHL32 EBX, 1'],
                    },
                    null,
                    2,
                  ),
                ),
              },
            ]
          : [
              {
                name: 'volume-readme.txt',
                mimeType: 'text/plain',
                layerIndex: params.subBrand === 'SmD-R' && layers.length > 1 ? 1 : 0,
                finalized: params.subBrand === 'SmD-ROM' || params.subBrand === 'SmD-ISO',
                notes: 'Volume creation manifest',
                contentBytes: enc.encode(
                  `Volume: ${params.volumeLabel}\nFormat: ${params.subBrand} (${spec.extension})\nRequired LaserKey: ${laserKey.keyId}\nProtocol: ${spec.protocolSummary}\n`,
                ),
              },
            ]
        : [];

      const created = await createEncryptedDiskArchive({
        volumeLabel: params.volumeLabel,
        subBrand: params.subBrand,
        publisher: params.publisher,
        description: params.description,
        password: params.password,
        laserKey,
        layers,
        initialFiles,
        kdfIterations: 60000,
      });

      this.disks.update((list) => [created.disk, ...list]);
      this.mountedMap.update((m) => ({
        ...m,
        [created.disk.id]: {
          vmk: created.vmk,
          laserKey: laserKey!,
          decryptedFiles: created.decryptedFiles,
        },
      }));
      this.activeDiskId.set(created.disk.id);
      this.selectedLayerIndex.set('all');
      this.selectedFileId.set(created.decryptedFiles[0]?.id ?? null);
      await this.persistNow();
      this.noticeMessage.set(
        `Created & mounted ${created.disk.volumeLabel}${created.disk.extension}. Back up LaserKey ${laserKey.keyId}.`,
      );
      return {disk: created.disk, laserKey};
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to create SegmentialDisk.',
      );
      return null;
    } finally {
      this.busyMessage.set(null);
    }
  }

  addHolographicLayer(diskId: string): void {
    this.errorMessage.set(null);
    const disk = this.disks().find((d) => d.id === diskId);
    if (!disk) return;
    try {
      const nextLayer = createNextLayer(disk.layers, disk.subBrand);
      const updatedDisk: SmdDiskArchive = {
        ...disk,
        updatedAt: new Date().toISOString(),
        layers: [...disk.layers, nextLayer],
      };
      this.disks.update((list) =>
        list.map((d) => (d.id === diskId ? updatedDisk : d)),
      );
      this.selectedLayerIndex.set(nextLayer.index);
      this.persist();
      this.noticeMessage.set(
        `Stacked new ${nextLayer.name} (${nextLayer.depthUm} um focal depth).`,
      );
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Cannot add holographic layer.',
      );
    }
  }

  finalizeLayer(diskId: string, layerIndex: number): void {
    this.errorMessage.set(null);
    const disk = this.disks().find((d) => d.id === diskId);
    const session = this.mountedMap()[diskId];
    if (!disk || !session) return;

    const updatedLayers = disk.layers.map((l) =>
      l.index === layerIndex ? {...l, finalized: true} : l,
    );
    const updatedEntries = disk.files.map((f) =>
      f.layerIndex === layerIndex ? {...f, finalized: true} : f,
    );
    const updatedDecrypted = session.decryptedFiles.map((f) =>
      f.layerIndex === layerIndex ? {...f, finalized: true} : f,
    );

    this.disks.update((list) =>
      list.map((d) =>
        d.id === diskId
          ? {
              ...d,
              layers: updatedLayers,
              files: updatedEntries,
              updatedAt: new Date().toISOString(),
            }
          : d,
      ),
    );
    this.mountedMap.update((m) => ({
      ...m,
      [diskId]: {...session, decryptedFiles: updatedDecrypted},
    }));
    this.persist();
    this.noticeMessage.set(`Layer L${layerIndex} finalized and write-locked.`);
  }

  async addFileToDisk(
    diskId: string,
    params: {
      name: string;
      mimeType: string;
      contentBytes: Uint8Array;
      layerIndex: number;
      notes?: string;
    },
  ): Promise<boolean> {
    this.errorMessage.set(null);
    const disk = this.disks().find((d) => d.id === diskId);
    const session = this.mountedMap()[diskId];
    if (!disk || !session) {
      this.errorMessage.set('Mount and decrypt the disk before writing files.');
      return false;
    }

    try {
      assertCanAddFile(disk, params.layerIndex);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Write blocked.');
      return false;
    }

    this.busyMessage.set(`Encrypting ${params.name} with unique 256-bit FEK...`);
    try {
      const now = new Date().toISOString();
      const fileId = `file-${bytesToHex(randomBytes(5))}`;
      const spec = getBrandSpec(disk.subBrand);
      const entry = await encryptFileEntry({
        vmk: session.vmk,
        diskId: disk.id,
        subBrand: disk.subBrand,
        layerIndex: params.layerIndex,
        fileId,
        orderIndex: disk.files.length,
        finalized: false,
        metadata: {
          name: params.name.trim() || 'untitled.txt',
          mimeType: params.mimeType || 'application/octet-stream',
          sizeBytes: params.contentBytes.length,
          updatedAt: now,
          notes: params.notes?.trim() ?? '',
        },
        contentBytes: params.contentBytes,
      });

      const textPreview =
        params.mimeType.startsWith('text/') ||
        params.mimeType.includes('json') ||
        params.mimeType.includes('svg') ||
        /\.(txt|md|json|csv|xml|html|css|ts|js|yaml|yml|log|ini|conf|svg)$/i.test(
          params.name,
        )
          ? new TextDecoder('utf-8', {fatal: false}).decode(params.contentBytes)
          : null;

      const decFile: DecryptedSmdFile = {
        id: fileId,
        name: params.name.trim() || 'untitled.txt',
        mimeType: params.mimeType || 'application/octet-stream',
        sizeBytes: params.contentBytes.length,
        layerIndex: params.layerIndex,
        finalized: false,
        contentBytes: params.contentBytes,
        textPreview,
        updatedAt: now,
        notes: params.notes?.trim() ?? '',
        sha256CipherHex: entry.sha256CipherHex,
        cipherByteLength: entry.cipherByteLength,
        pitGeometry: entry.pitGeometry,
        encryptionProtocol:
          spec.encryptionMode === 'Sabee-AES-256-GCM'
            ? `${spec.pitEncoding} · Sabee + AES-256-GCM`
            : `${spec.pitEncoding} · AES-256-GCM (Per-File FEK)`,
        sabeeProtected: entry.sabeeProtected,
        sabeeSegments: entry.sabeeSegments,
      };

      this.disks.update((list) =>
        list.map((d) =>
          d.id === diskId
            ? {...d, updatedAt: now, files: [...d.files, entry]}
            : d,
        ),
      );
      this.mountedMap.update((m) => ({
        ...m,
        [diskId]: {
          ...session,
          decryptedFiles: [...session.decryptedFiles, decFile],
        },
      }));
      this.selectedFileId.set(fileId);
      this.persist();
      this.noticeMessage.set(
        `Burned ${decFile.name} onto Layer L${params.layerIndex} (${entry.pitGeometry.totalBits} pit bits).`,
      );
      return true;
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to encrypt file.',
      );
      return false;
    } finally {
      this.busyMessage.set(null);
    }
  }

  async editFileOnDisk(
    diskId: string,
    fileId: string,
    params: {
      name: string;
      contentBytes: Uint8Array;
      notes: string;
      layerIndex: number;
    },
  ): Promise<boolean> {
    this.errorMessage.set(null);
    const disk = this.disks().find((d) => d.id === diskId);
    const session = this.mountedMap()[diskId];
    if (!disk || !session) return false;

    const existingEntry = disk.files.find((f) => f.id === fileId);
    const existingDec = session.decryptedFiles.find((f) => f.id === fileId);
    if (!existingEntry || !existingDec) return false;

    try {
      assertCanEditFile(disk, existingEntry);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Edit blocked.');
      return false;
    }

    this.busyMessage.set(`Re-encrypting ${params.name} & updating pit tracks...`);
    try {
      const now = new Date().toISOString();
      const orderIndex = disk.files.findIndex((f) => f.id === fileId);
      const spec = getBrandSpec(disk.subBrand);

      const newEntry = await encryptFileEntry({
        vmk: session.vmk,
        diskId: disk.id,
        subBrand: disk.subBrand,
        layerIndex: params.layerIndex,
        fileId,
        orderIndex: orderIndex >= 0 ? orderIndex : 0,
        finalized: existingEntry.finalized,
        metadata: {
          name: params.name.trim() || existingDec.name,
          mimeType: existingDec.mimeType,
          sizeBytes: params.contentBytes.length,
          updatedAt: now,
          notes: params.notes.trim(),
        },
        contentBytes: params.contentBytes,
      });

      const textPreview =
        existingDec.textPreview !== null ||
        existingDec.mimeType.startsWith('text/')
          ? new TextDecoder('utf-8', {fatal: false}).decode(params.contentBytes)
          : null;

      const updatedDec: DecryptedSmdFile = {
        ...existingDec,
        name: params.name.trim() || existingDec.name,
        sizeBytes: params.contentBytes.length,
        layerIndex: params.layerIndex,
        contentBytes: params.contentBytes,
        textPreview,
        updatedAt: now,
        notes: params.notes.trim(),
        sha256CipherHex: newEntry.sha256CipherHex,
        cipherByteLength: newEntry.cipherByteLength,
        pitGeometry: newEntry.pitGeometry,
        encryptionProtocol:
          spec.encryptionMode === 'Sabee-AES-256-GCM'
            ? `${spec.pitEncoding} · Sabee + AES-256-GCM`
            : `${spec.pitEncoding} · AES-256-GCM (Per-File FEK)`,
        sabeeProtected: newEntry.sabeeProtected,
        sabeeSegments: newEntry.sabeeSegments,
      };

      this.disks.update((list) =>
        list.map((d) =>
          d.id === diskId
            ? {
                ...d,
                updatedAt: now,
                files: d.files.map((f) => (f.id === fileId ? newEntry : f)),
              }
            : d,
        ),
      );
      this.mountedMap.update((m) => ({
        ...m,
        [diskId]: {
          ...session,
          decryptedFiles: session.decryptedFiles.map((f) =>
            f.id === fileId ? updatedDec : f,
          ),
        },
      }));
      this.persist();
      this.noticeMessage.set(`Re-encrypted ${updatedDec.name} with fresh FEK & IV.`);
      return true;
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to edit file.',
      );
      return false;
    } finally {
      this.busyMessage.set(null);
    }
  }

  deleteFileFromDisk(diskId: string, fileId: string): boolean {
    this.errorMessage.set(null);
    const disk = this.disks().find((d) => d.id === diskId);
    const session = this.mountedMap()[diskId];
    if (!disk || !session) return false;

    const existingEntry = disk.files.find((f) => f.id === fileId);
    if (!existingEntry) return false;

    try {
      assertCanDeleteFile(disk, existingEntry);
    } catch (err) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Delete blocked.');
      return false;
    }

    const deletedName =
      session.decryptedFiles.find((f) => f.id === fileId)?.name ?? 'file';

    this.disks.update((list) =>
      list.map((d) =>
        d.id === diskId
          ? {
              ...d,
              updatedAt: new Date().toISOString(),
              files: d.files.filter((f) => f.id !== fileId),
            }
          : d,
      ),
    );
    const remainingDecrypted = session.decryptedFiles.filter(
      (f) => f.id !== fileId,
    );
    this.mountedMap.update((m) => ({
      ...m,
      [diskId]: {...session, decryptedFiles: remainingDecrypted},
    }));

    if (this.selectedFileId() === fileId) {
      this.selectedFileId.set(remainingDecrypted[0]?.id ?? null);
    }
    this.persist();
    this.noticeMessage.set(`Erased ${deletedName} and reclaimed holographic sectors.`);
    return true;
  }

  async cloneMountedDiskToRewritable(
    sourceDiskId: string,
    targetBrand: 'SmD-RW' | 'SmD-X' = 'SmD-RW',
  ): Promise<void> {
    this.errorMessage.set(null);
    const sourceDisk = this.disks().find((d) => d.id === sourceDiskId);
    const session = this.mountedMap()[sourceDiskId];
    if (!sourceDisk || !session) {
      this.errorMessage.set('Unlock and mount the source disk before cloning.');
      return;
    }

    this.busyMessage.set(`Cloning ${sourceDisk.volumeLabel} to ${targetBrand}...`);
    try {
      const clonedLabel = `${sourceDisk.volumeLabel}_RW`;
      const clonedPass = `clone-${sourceDisk.volumeLabel.toLowerCase()}`;
      const newKey = await generateLaserKey({
        label: `${clonedLabel} LaserKey`,
        wavelengthNm: getBrandSpec(targetBrand).laserWavelengthNm,
        linkedVolumeLabel: clonedLabel,
        volumePasswordRecovery: clonedPass,
      });
      this.laserKeys.update((list) => [newKey, ...list]);

      const created = await createEncryptedDiskArchive({
        volumeLabel: clonedLabel,
        subBrand: targetBrand,
        publisher: sourceDisk.publisher,
        description: `Cloned rewritable copy of ${sourceDisk.volumeLabel}${sourceDisk.extension}. Password: ${clonedPass}`,
        password: clonedPass,
        laserKey: newKey,
        kdfIterations: 40000,
        layers: sourceDisk.layers.map((l) => ({...l, finalized: false})),
        initialFiles: session.decryptedFiles.map((f) => ({
          name: f.name,
          mimeType: f.mimeType,
          contentBytes: f.contentBytes,
          layerIndex: f.layerIndex,
          notes: f.notes,
          finalized: false,
        })),
      });

      this.disks.update((list) => [created.disk, ...list]);
      this.mountedMap.update((m) => ({
        ...m,
        [created.disk.id]: {
          vmk: created.vmk,
          laserKey: newKey,
          decryptedFiles: created.decryptedFiles,
        },
      }));
      this.activeDiskId.set(created.disk.id);
      this.selectedFileId.set(created.decryptedFiles[0]?.id ?? null);
      this.persist();
      this.noticeMessage.set(
        `Cloned to ${clonedLabel}${created.disk.extension} (password: ${clonedPass}, key: ${newKey.keyId}).`,
      );
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to clone disk.',
      );
    } finally {
      this.busyMessage.set(null);
    }
  }

  exportDiskBinary(diskId: string, overrideExtension?: string): void {
    if (!this.isBrowser) return;
    const disk = this.disks().find((d) => d.id === diskId);
    if (!disk) return;
    const bytes = serializeDiskImage(disk);
    const ext = overrideExtension ?? disk.extension;
    const filename = `${disk.volumeLabel.toLowerCase()}${ext}`;
    this.triggerDownload(bytes, filename, 'application/octet-stream');
    this.noticeMessage.set(
      `Exported ${filename} (${bytes.length.toLocaleString()} bytes, 2048B sector-aligned).`,
    );
  }

  importDiskBinary(bytes: Uint8Array): SmdDiskArchive | null {
    this.errorMessage.set(null);
    try {
      const parsed = parseDiskImage(bytes);
      const uniqueDisk: SmdDiskArchive = this.disks().some((d) => d.id === parsed.id)
        ? {...parsed, id: `${parsed.id}-${bytesToHex(randomBytes(2))}`}
        : parsed;

      this.disks.update((list) => [uniqueDisk, ...list]);
      this.activeDiskId.set(uniqueDisk.id);
      this.selectedLayerIndex.set('all');
      this.selectedFileId.set(null);
      this.persist();
      this.noticeMessage.set(
        `Loaded disk image ${uniqueDisk.volumeLabel}${uniqueDisk.extension}. Enter Password & LaserKey ${uniqueDisk.requiredKeyId} to decrypt.`,
      );
      return uniqueDisk;
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Failed to parse disk image.',
      );
      return null;
    }
  }

  async createNewLaserKey(label: string, wavelengthNm: number): Promise<LaserKey> {
    const key = await generateLaserKey({label, wavelengthNm});
    this.laserKeys.update((list) => [key, ...list]);
    this.persist();
    this.noticeMessage.set(`Generated LaserKey ${key.keyId}.`);
    return key;
  }

  importLaserKeyText(raw: string): LaserKey | null {
    this.errorMessage.set(null);
    try {
      const key = parseLaserKeyText(raw);
      if (!this.laserKeys().some((k) => k.fingerprint === key.fingerprint)) {
        this.laserKeys.update((list) => [key, ...list]);
        this.persist();
      }
      this.noticeMessage.set(`Imported LaserKey ${key.keyId}.`);
      return key;
    } catch (err) {
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Invalid LaserKey format.',
      );
      return null;
    }
  }

  exportLaserKeyFile(key: LaserKey): void {
    if (!this.isBrowser) return;
    const text = serializeLaserKey(key);
    this.triggerDownload(
      new TextEncoder().encode(text),
      `${key.keyId.toLowerCase()}.laserkey`,
      'application/json',
    );
    this.noticeMessage.set(`Exported ${key.keyId.toLowerCase()}.laserkey.`);
  }

  exportDecryptedFile(file: DecryptedSmdFile): void {
    if (!this.isBrowser) return;
    this.triggerDownload(file.contentBytes, file.name, file.mimeType);
  }

  private triggerDownload(
    bytes: Uint8Array,
    filename: string,
    mimeType: string,
  ): void {
    const copy = new Uint8Array(bytes);
    const blob = new Blob([copy.buffer], {type: mimeType});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
