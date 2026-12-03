import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPasswordHash,
  signSessionToken,
  SmdAccountVaultStore,
  verifyPasswordHash,
  verifySessionToken,
} from './server-account';
import type {SmdDiskArchive} from './app/core/smd-types';

test('scrypt password hashing verifies matching password and rejects wrong password', () => {
  const {saltHex, hashHex} = createPasswordHash('optical-secret-99');
  assert.equal(verifyPasswordHash('optical-secret-99', saltHex, hashHex), true);
  assert.equal(verifyPasswordHash('wrong-secret-00', saltHex, hashHex), false);
});

test('HMAC session token rejects tampered signature and expired tokens', () => {
  const secret = 'test-signing-secret-xyz';
  const valid = signSessionToken(
    {uid: 'usr-1', email: 'a@example.com', displayName: 'Alice'},
    secret,
    60_000,
  );
  const parsed = verifySessionToken(valid, secret);
  assert.equal(parsed?.uid, 'usr-1');

  const tampered = `${valid.slice(0, -2)}zz`;
  assert.equal(verifySessionToken(tampered, secret), null);

  const expired = signSessionToken(
    {uid: 'usr-1', email: 'a@example.com', displayName: 'Alice'},
    secret,
    -1000,
  );
  assert.equal(verifySessionToken(expired, secret), null);
});

test('SmdAccountVaultStore isolates account disks per user and enforces auth checks', () => {
  const store = new SmdAccountVaultStore({storageFilePath: null, sessionSecret: 'unit-secret'});

  const alice = store.registerAccount({
    email: 'alice@mahigo.io',
    displayName: 'Alice',
    password: 'alice-password',
  });
  const bob = store.registerAccount({
    email: 'bob@mahigo.io',
    displayName: 'Bob',
    password: 'bob-password',
  });

  assert.throws(
    () =>
      store.registerAccount({
        email: 'alice@mahigo.io',
        displayName: 'Alice Dup',
        password: 'password123',
      }),
    /already exists/,
  );

  assert.throws(
    () => store.loginAccount({email: 'alice@mahigo.io', password: 'bad-password'}),
    /Invalid email or password/,
  );

  const loginOk = store.loginAccount({
    email: 'alice@mahigo.io',
    password: 'alice-password',
  });
  assert.equal(loginOk.user.uid, alice.user.uid);
  assert.equal(store.authenticateToken(`Bearer ${loginOk.token}`)?.uid, alice.user.uid);

  const sampleDisk: SmdDiskArchive = {
    magic: 'MSMD',
    version: 2,
    id: 'disk-alice-1',
    volumeLabel: 'ALICE_ARCHIVE',
    subBrand: 'SmD-X',
    extension: '.smdx',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    publisher: 'Alice',
    description: 'Private archive',
    saltB64: 'AAAA',
    requiredKeyId: 'LK-380NM-000001',
    requiredKeyFingerprint: '0000010000010000',
    laserWavelengthNm: 380,
    volumeVerifyCipherB64: 'BBBB',
    volumeVerifyIvB64: 'CCCC',
    layers: [],
    files: [],
    protocol: {
      kdf: 'PBKDF2-HMAC-SHA256',
      kdfIterations: 10000,
      volumeCipher: 'AES-256-GCM',
      fileCipher: 'AES-256-GCM-PerFile-FEK',
      pitEncoding: 'HoloStack-256 NRZI',
    },
  };

  store.saveAccountVault(alice.user.uid, [sampleDisk], []);
  assert.equal(store.getAccountVault(alice.user.uid).disks.length, 1);
  assert.equal(store.getAccountVault(bob.user.uid).disks.length, 0);

  assert.equal(store.deleteAccountDisk(bob.user.uid, 'disk-alice-1'), false);
  assert.equal(store.getAccountVault(alice.user.uid).disks.length, 1);
  assert.equal(store.deleteAccountDisk(alice.user.uid, 'disk-alice-1'), true);
  assert.equal(store.getAccountVault(alice.user.uid).disks.length, 0);

  const cookieSession = store.authenticateRequest(
    undefined,
    `other=1; smd_session=${encodeURIComponent(loginOk.token)}; theme=light`,
  );
  assert.equal(cookieSession?.uid, alice.user.uid);
  assert.equal(
    store.authenticateRequest(undefined, 'smd_session=tampered.token'),
    null,
  );
});

