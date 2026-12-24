import assert from 'node:assert/strict';
import { test } from 'node:test';

// Ensure minimal boot env vars exist when importing storage helper under tsx --test.
process.env.NEXT_PUBLIC_APP_NAME ??= 'Qiroasro';
process.env.NEXT_PUBLIC_APP_URL ??= 'http://localhost:3000';
process.env.BETTER_AUTH_SECRET ??= 'unit-test-secret-minimum-32-characters';
process.env.DATABASE_URL ??= 'postgresql://u:p@localhost:5432/qiroasro_test';
process.env.DATABASE_URL_DIRECT ??=
  'postgresql://u:p@localhost:5432/qiroasro_test';
process.env.GOOGLE_CLIENT_ID ??= 'unit-test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET ??= 'unit-test-google-client-secret';

void test('storage helpers invariants', async (t) => {
  const storage = await import('../storage');

  await t.test('normalizes and allowlists audio MIME types', () => {
    assert.equal(
      storage.normalizeMimeType('AUDIO/WEBM; codecs=opus'),
      'audio/webm',
    );
    assert.equal(
      storage.isAllowedAudioMimeType('audio/webm;codecs=opus'),
      true,
    );
    assert.equal(storage.isAllowedAudioMimeType('audio/mp4'), true);
    assert.equal(storage.isAllowedAudioMimeType('audio/wav'), true);
    assert.equal(storage.isAllowedAudioMimeType('video/mp4'), false);
    assert.equal(
      storage.isAllowedAudioMimeType('application/octet-stream'),
      false,
    );
  });

  await t.test('generates unique random UUID-backed object keys', () => {
    const a = storage.generateStorageObjectKey('submissions');
    const b = storage.generateStorageObjectKey('submissions');
    const c = storage.generateStorageObjectKey('voice-notes');

    assert.notEqual(a, b);
    assert.match(
      a,
      /^submissions\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    assert.match(
      c,
      /^voice-notes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
  });

  await t.test('caps presigned GET TTL at 900 seconds (15 minutes)', () => {
    assert.equal(storage.resolvePresignedGetTtl(300), 300);
    assert.equal(storage.resolvePresignedGetTtl(900), 900);
    assert.equal(
      storage.resolvePresignedGetTtl(3600),
      storage.MAX_PRESIGNED_GET_TTL_SEC,
    );
    assert.throws(() => storage.resolvePresignedGetTtl(0), RangeError);
  });

  await t.test('fails closed when S3 config is incomplete', () => {
    assert.throws(
      () =>
        storage.getStorageConfig({
          endpoint: undefined,
          bucket: undefined,
          accessKeyId: undefined,
          secretAccessKey: undefined,
        }),
      /Missing required env vars/,
    );

    assert.throws(
      () =>
        storage.getStorageConfig({
          endpoint: 'https://example.r2.cloudflarestorage.com',
          bucket: 'qiroasro-test',
          accessKeyId: 'test-key',
          secretAccessKey: undefined,
        }),
      /Missing required env vars: S3_SECRET_ACCESS_KEY/,
    );

    const cfg = storage.getStorageConfig({
      endpoint: 'https://example.r2.cloudflarestorage.com',
      region: 'auto',
      bucket: 'qiroasro-test',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
      forcePathStyle: false,
    });
    assert.equal(cfg.bucket, 'qiroasro-test');
    assert.equal(cfg.region, 'auto');
  });
});
