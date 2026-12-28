import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTigrisVirtualHost,
  createTigrisPresignedUrl,
  isSafeTigrisObjectKey,
  resolveTigrisConfig,
  sanitizeUploadFilename,
  validateUploadFile,
} from '../../../api/tigris/_lib.ts';

test('Tigris virtual-hosted URL builder formats bucket subdomain properly', () => {
  const vh = buildTigrisVirtualHost('skillswap', 'https://t3.storage.dev');
  assert.equal(vh.host, 'skillswap.t3.storage.dev');
  assert.equal(vh.origin, 'https://skillswap.t3.storage.dev');

  const alreadyPrefixed = buildTigrisVirtualHost('skillswap', 'https://skillswap.t3.storage.dev');
  assert.equal(alreadyPrefixed.host, 'skillswap.t3.storage.dev');
});

test('SigV4 presigner creates deterministic virtual-hosted presigned PUT/GET URLs', () => {
  const cfg = {
    configured: true,
    accessKeyId: 'tid_test_key_id',
    secretAccessKey: 'tsec_test_secret_value',
    bucket: 'skillswap',
    endpoint: 'https://t3.storage.dev',
    region: 'auto',
  };
  const now = new Date('2026-12-28T12:00:00.000Z');
  const putUrl = createTigrisPresignedUrl({
    config: cfg,
    method: 'PUT',
    key: 'skill-demos/user123/12345_demo.mp4',
    expiresInSeconds: 600,
    now,
  });

  const parsed = new URL(putUrl);
  assert.equal(parsed.origin, 'https://skillswap.t3.storage.dev');
  assert.equal(parsed.pathname, '/skill-demos/user123/12345_demo.mp4');
  assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '600');
  assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.equal(parsed.searchParams.get('X-Amz-Credential'), 'tid_test_key_id/20261228/auto/s3/aws4_request');
  assert.match(parsed.searchParams.get('X-Amz-Signature') || '', /^[a-f0-9]{64}$/);

  const getUrl = createTigrisPresignedUrl({
    config: cfg,
    method: 'GET',
    key: 'skill-demos/user123/12345_demo.mp4',
    expiresInSeconds: 900,
    extraQuery: {
      'response-content-disposition': 'inline; filename="demo.mp4"',
    },
    now,
  });
  assert.ok(getUrl.includes('response-content-disposition=inline%3B%20filename%3D%22demo.mp4%22'));
});

test('Object key validator blocks traversal and unknown prefixes', () => {
  assert.equal(isSafeTigrisObjectKey('skill-demos/uid_1/123_demo.mp4'), true);
  assert.equal(isSafeTigrisObjectKey('courses/course_9/123_slides.pdf'), true);
  assert.equal(isSafeTigrisObjectKey('skill-demos/../secret/file.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('/skill-demos/uid_1/demo.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('skill-demos//uid_1/demo.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('private-root/uid_1/demo.mp4'), false);
});

test('Upload validation enforces extension allowlist, blocks dangerous types, and permits > 4.5 MB', () => {
  const validDemo = validateUploadFile('skill_demo', 'my demo video.mp4', 85 * 1024 * 1024, 'video/mp4');
  assert.equal(validDemo.safeFilename, 'my_demo_video.mp4');
  assert.equal(validDemo.mimeType, 'video/mp4');

  assert.throws(() => validateUploadFile('skill_demo', 'evil.html', 1024, 'text/html'));
  assert.throws(() => validateUploadFile('skill_demo', 'vector.svg', 1024, 'image/svg+xml'));
  assert.throws(() => validateUploadFile('skill_demo', 'notes.pdf', 1024, 'application/pdf'));
  assert.throws(() => validateUploadFile('course_file', 'empty.zip', 0, 'application/zip'));
  assert.equal(sanitizeUploadFilename('../../quoted"name.mp4'), 'quoted_name.mp4');
});

test('resolveTigrisConfig reads ACCESS secret env var with skillswap defaults', () => {
  const prevAccess = process.env.ACCESS;
  const prevSecret = process.env.TIGRIS_SECRET_ACCESS_KEY;
  try {
    delete process.env.TIGRIS_SECRET_ACCESS_KEY;
    delete process.env.ACCESS;
    assert.equal(resolveTigrisConfig().configured, false);

    process.env.ACCESS = 'tsec_example_secret';
    const cfg = resolveTigrisConfig();
    assert.equal(cfg.configured, true);
    assert.equal(cfg.secretAccessKey, 'tsec_example_secret');
    assert.equal(cfg.bucket, 'skillswap');
    assert.equal(cfg.endpoint, 'https://t3.storage.dev');
    assert.equal(cfg.region, 'auto');
    assert.ok(cfg.accessKeyId.startsWith('tid_'));
  } finally {
    if (prevAccess === undefined) delete process.env.ACCESS;
    else process.env.ACCESS = prevAccess;
    if (prevSecret === undefined) delete process.env.TIGRIS_SECRET_ACCESS_KEY;
    else process.env.TIGRIS_SECRET_ACCESS_KEY = prevSecret;
  }
});
