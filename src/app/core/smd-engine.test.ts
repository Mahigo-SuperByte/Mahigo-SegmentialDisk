import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_SUB_BRANDS,
  assertCanAddFile,
  assertCanDeleteFile,
  assertCanEditFile,
  bytesToMicroscopicPits,
  createDefaultLayers,
  createNextLayer,
  getBrandSpec,
  parseDiskImage,
  serializeDiskImage,
} from './smd-format';
import {
  createEncryptedDiskArchive,
  generateLaserKey,
  parseLaserKeyText,
  sabeeDecryptBytes,
  sabeeEncryptBytes,
  serializeLaserKeyCompact,
  unlockEncryptedDiskArchive,
} from './smd-crypto';
import {
  createInitialGameState,
  parseSmdGamePackage,
  project3DPoint,
  stepGameFrame,
} from './smd-game-emu';

test('sub-brands expose distinct extensions, encodings, and permission rules', () => {
  const extensions = new Set(ALL_SUB_BRANDS.map((b) => getBrandSpec(b).extension));
  assert.equal(extensions.size, ALL_SUB_BRANDS.length);

  assert.equal(getBrandSpec('SmD-ROM').canEdit, false);
  assert.equal(getBrandSpec('SmD-ROM').canDelete, false);
  assert.equal(getBrandSpec('SmD-R').canAppend, true);
  assert.equal(getBrandSpec('SmD-R').canEdit, false);
  assert.equal(getBrandSpec('SmD-RW').canEdit, true);
  assert.equal(getBrandSpec('SmD-RW').canDelete, true);
  assert.equal(getBrandSpec('SmD-X').unlimitedLayers, true);
});

test('unlimited holographic layer stacking increments depth and rejects SmD-ROM', () => {
  const layers = createDefaultLayers('SmD-X', 3);
  assert.equal(layers.length, 3);

  const l3 = createNextLayer(layers, 'SmD-X');
  assert.equal(l3.index, 3);
  assert.ok(l3.depthUm > layers[2].depthUm);

  const l4 = createNextLayer([...layers, l3], 'SmD-X');
  assert.equal(l4.index, 4);

  const romLayers = createDefaultLayers('SmD-ROM', 2);
  assert.throws(() => createNextLayer(romLayers, 'SmD-ROM'), /fixed-layer read-only/);
});

test('sub-brand mutation checks enforce SmD-R write-once and SmD-ROM read-only', () => {
  const smdRLayers = createDefaultLayers('SmD-R', 2); // L0 finalized, L1 open
  assert.throws(
    () => assertCanAddFile({subBrand: 'SmD-R', layers: smdRLayers}, 0),
    /finalized/,
  );
  assert.doesNotThrow(() =>
    assertCanAddFile({subBrand: 'SmD-R', layers: smdRLayers}, 1),
  );
  assert.throws(
    () => assertCanEditFile({subBrand: 'SmD-R', layers: smdRLayers}, {finalized: false, layerIndex: 1}),
    /Edit blocked/,
  );
  assert.throws(
    () => assertCanDeleteFile({subBrand: 'SmD-ROM', layers: createDefaultLayers('SmD-ROM', 2)}, {finalized: true, layerIndex: 0}),
    /Delete blocked/,
  );
});

test('microscopic pit encoder produces deterministic 3T-11T optical runs', () => {
  const spec = getBrandSpec('SmD-X');
  const cipher = new Uint8Array([0xa4, 0x19, 0xff, 0x08, 0x5c, 0x31]);
  const geoA = bytesToMicroscopicPits(cipher, spec, 1, 0);
  const geoB = bytesToMicroscopicPits(cipher, spec, 1, 0);

  assert.deepEqual(geoA, geoB);
  assert.equal(geoA.totalBits, cipher.length * 8);
  assert.ok(geoA.runs.length > 0);
  assert.ok(geoA.runs.every((r) => r.lengthT >= 3 && r.lengthT <= 11));
  assert.ok(geoA.pitDensityRatio > 0 && geoA.pitDensityRatio < 1);
});

test('LaserKey serialization, per-file AES-256-GCM encryption, and decryption round-trip', async () => {
  const key = await generateLaserKey({
    label: 'Lab Master 380',
    wavelengthNm: 380,
    deterministicSeed: 'unit-test-seed-1',
  });
  const compact = serializeLaserKeyCompact(key);
  const parsedKey = parseLaserKeyText(compact);
  assert.equal(parsedKey.fingerprint, key.fingerprint);
  assert.equal(parsedKey.secretHex, key.secretHex);

  const enc = new TextEncoder();
  const created = await createEncryptedDiskArchive({
    volumeLabel: 'HOLO_VAULT_01',
    subBrand: 'SmD-X',
    publisher: 'Mahigo Lab',
    description: 'Unit test holographic vault',
    password: 'correct-horse-laser-staple',
    laserKey: parsedKey,
    kdfIterations: 5000,
    initialFiles: [
      {
        name: 'manifest.json',
        mimeType: 'application/json',
        contentBytes: enc.encode('{"status":"secured"}'),
        layerIndex: 0,
        notes: 'Layer 0 root manifest',
      },
      {
        name: 'deep-notes.txt',
        mimeType: 'text/plain',
        contentBytes: enc.encode('Multi-layer holographic payload'),
        layerIndex: 2,
      },
    ],
  });

  // Verify unique FEK wrapping and encrypted storage
  assert.equal(created.disk.files.length, 2);
  assert.notEqual(created.disk.files[0].wrappedFekB64, created.disk.files[1].wrappedFekB64);

  // Binary sector image export & import round-trip
  const binaryImg = serializeDiskImage(created.disk);
  assert.equal(binaryImg.length % 2048, 0);
  const parsedDisk = parseDiskImage(binaryImg);
  assert.equal(parsedDisk.volumeLabel, 'HOLO_VAULT_01');

  // Corrupting a byte in binary image fails checksum
  const corruptedImg = new Uint8Array(binaryImg);
  corruptedImg[40] ^= 0xff;
  assert.throws(() => parseDiskImage(corruptedImg), /checksum mismatch|Corrupted/);

  // Wrong password fails decryption
  await assert.rejects(
    () => unlockEncryptedDiskArchive(parsedDisk, 'wrong-password', parsedKey),
    /Decryption failed/,
  );

  // Wrong LaserKey fails decryption
  const wrongKey = await generateLaserKey({
    label: 'Wrong Key',
    wavelengthNm: 380,
    deterministicSeed: 'wrong-seed',
  });
  await assert.rejects(
    () => unlockEncryptedDiskArchive(parsedDisk, 'correct-horse-laser-staple', wrongKey),
    /LaserKey mismatch/,
  );

  // Correct Password + LaserKey decrypts all files cleanly
  const unlocked = await unlockEncryptedDiskArchive(
    parsedDisk,
    'correct-horse-laser-staple',
    parsedKey,
  );
  assert.equal(unlocked.decryptedFiles.length, 2);
  assert.equal(unlocked.decryptedFiles[0].textPreview, '{"status":"secured"}');
  assert.equal(unlocked.decryptedFiles[1].layerIndex, 2);
  assert.equal(unlocked.decryptedFiles[1].textPreview, 'Multi-layer holographic payload');
});

test('Sabee SegmentaryBinaryEncryption transforms and restores binary segments accurately', () => {
  const key = new Uint8Array(32).map((_, idx) => (idx * 17 + 9) & 0xff);
  const wrongKey = new Uint8Array(32).map((_, idx) => (idx * 5 + 3) & 0xff);
  const plain = new TextEncoder().encode(
    'ORBITAL_STRIKER_32X_SABEE_SEGMENTARY_BINARY_ENCRYPTION_PAYLOAD_TEST',
  );

  const {encodedBytes, segmentCount} = sabeeEncryptBytes(plain, key);
  assert.ok(segmentCount >= 4);
  assert.notDeepEqual(encodedBytes, plain);

  const restored = sabeeDecryptBytes(encodedBytes, key);
  assert.deepEqual(restored, plain);

  const mangled = sabeeDecryptBytes(encodedBytes, wrongKey);
  assert.notDeepEqual(mangled, plain);
});

test('SmD-G game disc and Baby-ray 8cm trilingual disc specs, Sabee encryption, and 32-bit x86 runtime', async () => {
  const gSpec = getBrandSpec('SmD-G');
  assert.equal(gSpec.extension, '.smdg');
  assert.equal(gSpec.encryptionMode, 'Sabee-AES-256-GCM');
  assert.equal(gSpec.supportsGameExecution, true);

  const brSpec = getBrandSpec('Baby-ray');
  assert.equal(brSpec.extension, '.smdbr');
  assert.equal(brSpec.discDiameterCm, 8);
  assert.deepEqual(brSpec.supportedLanguages, ['en', 'ja', 'bn']);

  const gKey = await generateLaserKey({
    label: 'Game Console Key',
    wavelengthNm: 405,
    deterministicSeed: 'game-unit-test',
  });
  const enc = new TextEncoder();

  const gameDisk = await createEncryptedDiskArchive({
    volumeLabel: 'TEST_GAME_G',
    subBrand: 'SmD-G',
    publisher: 'Mahigo Interactive',
    description: '32-bit x86 optical game test',
    password: 'game-pass',
    laserKey: gKey,
    kdfIterations: 2000,
    initialFiles: [
      {
        name: 'game-metadata.json',
        mimeType: 'application/json',
        layerIndex: 0,
        contentBytes: enc.encode(
          JSON.stringify({
            discId: 'MSMD-G-001',
            title: 'Test Striker',
            subtitle: '32-Bit X86',
            publisher: 'Mahigo',
            cpuArch: '32-bit Custom x86 (x86-SmD32)',
            defaultMode: '3D',
            frameRateTarget: 60,
          }),
        ),
      },
      {
        name: 'game-assets.json',
        mimeType: 'application/json',
        layerIndex: 1,
        contentBytes: enc.encode(
          JSON.stringify({
            shipColor: '#38bdf8',
            targetColor: '#f59e0b',
            gridColor: '#1e293b',
            horizonColor: '#0ea5e9',
            starCount: 30,
            tunnelDepth: 10,
          }),
        ),
      },
      {
        name: 'game-code.js',
        mimeType: 'application/javascript',
        layerIndex: 2,
        contentBytes: enc.encode(
          'function initEngine() { return true; }\nfunction stepPhysics(dt) { return dt; }',
        ),
      },
      {
        name: 'game-functions.json',
        mimeType: 'application/json',
        layerIndex: 2,
        contentBytes: enc.encode(
          JSON.stringify({
            playerSpeed: 1.4,
            laserCooldownMs: 140,
            targetSpawnRate: 1,
            scorePerHit: 100,
            shieldMax: 5,
            x86Microcode: ['MOV32 EAX, 0x10', 'ADD32 EAX, ECX', 'XOR32 EDI, 0x5A', 'CMP32 EAX, ECX'],
          }),
        ),
      },
    ],
  });

  assert.equal(gameDisk.disk.protocol.sabeeCipher, 'SegmentaryBinaryEncryption-v1');
  assert.ok(gameDisk.disk.files.every((f) => f.sabeeProtected === true));

  const unlocked = await unlockEncryptedDiskArchive(gameDisk.disk, 'game-pass', gKey);
  const pkg = parseSmdGamePackage(unlocked.decryptedFiles);
  assert.equal(pkg.metadata.sabeeVerified, true);
  assert.deepEqual(pkg.parsedJsModules, ['initEngine', 'stepPhysics']);

  const state0 = createInitialGameState(pkg, '3D');
  const state1 = stepGameFrame(
    state0,
    {left: false, right: true, up: false, down: false, fire: true},
    pkg,
    0.016,
  );
  assert.ok(state1.playerX > state0.playerX);
  assert.equal(state1.projectiles.length, 1);
  assert.ok(state1.cpu.cycleCount > 0);
  const proj = project3DPoint(0.2, 0.1, 4.0, 800, 450);
  assert.ok(proj.sx > 400 && proj.sy < 225);
});

test('LaserKey preserves linkedVolumeLabel and volumePasswordRecovery across compact serialization', async () => {
  const key = await generateLaserKey({
    label: 'SmD-G Console Optical Key',
    wavelengthNm: 405,
    deterministicSeed: 'mahigo-game-seed-405',
    linkedVolumeLabel: 'ORBITAL_STRIKER_G',
    volumePasswordRecovery: 'sabee-game-x86',
  });

  const compact = serializeLaserKeyCompact(key);
  const parsed = parseLaserKeyText(compact);
  assert.equal(parsed.label, 'SmD-G Console Optical Key');
  assert.equal(parsed.linkedVolumeLabel, 'ORBITAL_STRIKER_G');
  assert.equal(parsed.volumePasswordRecovery, 'sabee-game-x86');
});

