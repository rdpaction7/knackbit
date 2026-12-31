import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildArchiveObjectKey,
  buildArchiveProxyUrl,
  buildCdnDownloadUrl,
  buildCompleteMultipartXml,
  buildPublicImageAccessPath,
  buildTigrisVirtualHost,
  computeMultipartPartSize,
  createArchiveProxyToken,
  createTigrisPresignedUrl,
  isArchiveObjectKey,
  isPublicArchiveImageKey,
  isSafeTigrisObjectKey,
  isSafeUploadId,
  normalizeHttpsBaseUrlServer,
  parseMultipartUploadId,
  resolveEffectiveStorageProvider,
  resolveTigrisConfig,
  sanitizeUploadFilename,
  validateArchiveUploadFile,
  validateUploadFile,
} from '../../../api/tigris/_lib.ts';

test('S3 virtual-hosted URL builder formats Backblaze B2 bucket subdomain properly', () => {
  const vh = buildTigrisVirtualHost('skillswapknackbithere', 'https://s3.us-east-005.backblazeb2.com');
  assert.equal(vh.host, 'skillswapknackbithere.s3.us-east-005.backblazeb2.com');
  assert.equal(vh.origin, 'https://skillswapknackbithere.s3.us-east-005.backblazeb2.com');

  const alreadyPrefixed = buildTigrisVirtualHost(
    'skillswapknackbithere',
    'https://skillswapknackbithere.s3.us-east-005.backblazeb2.com'
  );
  assert.equal(alreadyPrefixed.host, 'skillswapknackbithere.s3.us-east-005.backblazeb2.com');
});

test('SigV4 presigner creates deterministic virtual-hosted presigned PUT/GET URLs', () => {
  const cfg = {
    configured: true,
    accessKeyId: '0055348d8aeebf00000000002',
    secretAccessKey: 'K005_test_secret_value',
    bucket: 'skillswapknackbithere',
    endpoint: 'https://s3.us-east-005.backblazeb2.com',
    region: 'us-east-005',
    cdnBaseUrl: 'https://cdn.luffi.tech',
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
  assert.equal(parsed.origin, 'https://skillswapknackbithere.s3.us-east-005.backblazeb2.com');
  assert.equal(parsed.pathname, '/skill-demos/user123/12345_demo.mp4');
  assert.equal(parsed.searchParams.get('X-Amz-Algorithm'), 'AWS4-HMAC-SHA256');
  assert.equal(parsed.searchParams.get('X-Amz-Expires'), '600');
  assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'host');
  assert.equal(
    parsed.searchParams.get('X-Amz-Credential'),
    '0055348d8aeebf00000000002/20261228/us-east-005/s3/aws4_request'
  );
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

  const cdnInline = buildCdnDownloadUrl({
    cdnBaseUrl: cfg.cdnBaseUrl,
    bucket: cfg.bucket,
    key: 'skill-demos/user123/12345_demo.mp4',
    authorizationToken: '4_test_token',
    disposition: 'inline',
    safeFilename: 'demo.mp4',
  });
  assert.equal(
    cdnInline,
    'https://cdn.luffi.tech/file/skillswapknackbithere/skill-demos/user123/12345_demo.mp4?Authorization=4_test_token'
  );

  const cdnAttachment = buildCdnDownloadUrl({
    cdnBaseUrl: cfg.cdnBaseUrl,
    bucket: cfg.bucket,
    key: 'courses/c1/lesson.mp4',
    authorizationToken: '4_test_token',
    disposition: 'attachment',
    safeFilename: 'lesson.mp4',
  });
  assert.ok(cdnAttachment.startsWith('https://cdn.luffi.tech/file/skillswapknackbithere/courses/c1/lesson.mp4?'));
  assert.ok(cdnAttachment.includes('Authorization=4_test_token'));
  assert.ok(cdnAttachment.includes('b2ContentDisposition=attachment'));
});

test('Object key validator blocks traversal and unsupported namespaces while allowing media & asset namespaces', () => {
  assert.equal(isSafeTigrisObjectKey('skill-demos/uid_1/123_demo.mp4'), true);
  assert.equal(isSafeTigrisObjectKey('courses/course_9/123_lesson.webm'), true);
  assert.equal(isSafeTigrisObjectKey('thumbnails/course_9/123_cover.png'), true);
  assert.equal(isSafeTigrisObjectKey('avatars/uid_1/123_pic.jpg'), true);
  assert.equal(isSafeTigrisObjectKey('certificates/course_9/123_cert.png'), true);
  assert.equal(isSafeTigrisObjectKey('skill-demos/../secret/file.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('/skill-demos/uid_1/demo.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('skill-demos//uid_1/demo.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('private-root/uid_1/demo.mp4'), false);
});

test('Upload validation accepts course files, videos, and thumbnails up to 5 GB while blocking unsafe extensions', () => {
  const validDemo = validateUploadFile('skill_demo', 'my demo video.mp4', 85 * 1024 * 1024, 'video/mp4');
  assert.equal(validDemo.safeFilename, 'my_demo_video.mp4');
  assert.equal(validDemo.mimeType, 'video/mp4');

  const validCourseVideo = validateUploadFile('course_file', 'lecture_01.mov', 120 * 1024 * 1024, 'video/quicktime');
  assert.equal(validCourseVideo.mimeType, 'video/quicktime');

  assert.equal(validateUploadFile('course_file', 'notes.pdf', 1024, 'application/pdf').mimeType, 'application/pdf');
  assert.equal(validateUploadFile('course_file', 'archive.zip', 1024, 'application/zip').mimeType, 'application/zip');
  assert.equal(validateUploadFile('thumbnail', 'cover.png', 1024, 'image/png').mimeType, 'image/png');

  assert.throws(() => validateUploadFile('skill_demo', 'evil.html', 1024, 'text/html'));
  assert.throws(() => validateUploadFile('skill_demo', 'vector.svg', 1024, 'image/svg+xml'));
  assert.throws(() => validateUploadFile('skill_demo', 'notes.pdf', 1024, 'application/pdf'));
  assert.throws(() => validateUploadFile('thumbnail', 'clip.mp4', 1024, 'video/mp4'));
  assert.throws(() => validateUploadFile('course_file', 'empty.mp4', 0, 'video/mp4'));
  assert.equal(sanitizeUploadFilename('../../quoted"name.mp4'), 'quoted_name.mp4');
});

test('resolveTigrisConfig reads ACCESS secret env var with Backblaze B2 & CDN defaults', () => {
  const prevAccess = process.env.ACCESS;
  const prevSecret = process.env.TIGRIS_SECRET_ACCESS_KEY;
  const prevTigrisKey = process.env.TIGRIS_ACCESS_KEY_ID;
  const prevTigrisEndpoint = process.env.TIGRIS_ENDPOINT;
  const prevTigrisBucket = process.env.TIGRIS_BUCKET;
  const prevTigrisRegion = process.env.TIGRIS_REGION;
  const prevB2Bucket = process.env.B2_BUCKET;
  const prevB2Region = process.env.B2_REGION;
  try {
    delete process.env.TIGRIS_SECRET_ACCESS_KEY;
    delete process.env.ACCESS;
    assert.equal(resolveTigrisConfig().configured, false);

    process.env.ACCESS = 'K005_example_secret';
    process.env.TIGRIS_ACCESS_KEY_ID = 'tid_stale_key';
    process.env.TIGRIS_ENDPOINT = 'https://t3.storage.dev';
    process.env.TIGRIS_BUCKET = 'stale-bucket';
    process.env.TIGRIS_REGION = 'auto';
    process.env.B2_BUCKET = 'Skillswapknackbithere';
    process.env.B2_REGION = 'US-East';

    const cfg = resolveTigrisConfig();
    assert.equal(cfg.configured, true);
    assert.equal(cfg.secretAccessKey, 'K005_example_secret');
    assert.equal(cfg.bucket, 'skillswapknackbithere');
    assert.equal(cfg.endpoint, 'https://s3.us-east-005.backblazeb2.com');
    assert.equal(cfg.region, 'us-east-005');
    assert.equal(cfg.cdnBaseUrl, 'https://cdn.luffi.tech');
    assert.equal(cfg.accessKeyId, '0055348d8aeebf00000000002');
  } finally {
    if (prevAccess === undefined) delete process.env.ACCESS;
    else process.env.ACCESS = prevAccess;
    if (prevSecret === undefined) delete process.env.TIGRIS_SECRET_ACCESS_KEY;
    else process.env.TIGRIS_SECRET_ACCESS_KEY = prevSecret;
    if (prevTigrisKey === undefined) delete process.env.TIGRIS_ACCESS_KEY_ID;
    else process.env.TIGRIS_ACCESS_KEY_ID = prevTigrisKey;
    if (prevTigrisEndpoint === undefined) delete process.env.TIGRIS_ENDPOINT;
    else process.env.TIGRIS_ENDPOINT = prevTigrisEndpoint;
    if (prevTigrisBucket === undefined) delete process.env.TIGRIS_BUCKET;
    else process.env.TIGRIS_BUCKET = prevTigrisBucket;
    if (prevTigrisRegion === undefined) delete process.env.TIGRIS_REGION;
    else process.env.TIGRIS_REGION = prevTigrisRegion;
    if (prevB2Bucket === undefined) delete process.env.B2_BUCKET;
    else process.env.B2_BUCKET = prevB2Bucket;
    if (prevB2Region === undefined) delete process.env.B2_REGION;
    else process.env.B2_REGION = prevB2Region;
  }
});

test('Multipart upload helpers compute safe part counts, XML payloads, and upload IDs', () => {
  const normal = computeMultipartPartSize(50 * 1024 * 1024);
  assert.equal(normal.partSize, 8 * 1024 * 1024);
  assert.equal(normal.partCount, 7);

  const huge = computeMultipartPartSize(100 * 1024 * 1024 * 1024);
  assert.ok(huge.partCount <= 10_000);
  assert.ok(huge.partSize >= 8 * 1024 * 1024);

  assert.equal(
    parseMultipartUploadId('<InitiateMultipartUploadResult><UploadId>abc_123-xyz</UploadId></InitiateMultipartUploadResult>'),
    'abc_123-xyz'
  );
  assert.equal(parseMultipartUploadId('<Result><UploadId>bad id with spaces</UploadId></Result>'), null);
  assert.equal(isSafeUploadId('ok-id.123'), true);
  assert.equal(isSafeUploadId('bad<tag>'), false);

  const xml = buildCompleteMultipartXml([
    { partNumber: 2, etag: '"etag-two"' },
    { partNumber: 1, etag: 'etag-one' },
  ]);
  assert.equal(
    xml,
    '<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;etag-one&quot;</ETag></Part><Part><PartNumber>2</PartNumber><ETag>&quot;etag-two&quot;</ETag></Part></CompleteMultipartUpload>'
  );
});

test('Internet Archive key builders, all-storage validation, and 2-3h expiring CF Worker tokens work securely', () => {
  const coursePdfKey = buildArchiveObjectKey('course_file', 'u1', 'course_abc', 'syllabus.pdf');
  assert.match(coursePdfKey, /^courses\/course_abc\/ia_\d+_[a-f0-9]{8}_syllabus\.pdf$/);
  assert.equal(isArchiveObjectKey(coursePdfKey), true);
  assert.equal(isPublicArchiveImageKey(coursePdfKey), false);

  const thumbKey = buildArchiveObjectKey('thumbnail', 'u1', 'course_abc', 'cover.webp');
  assert.match(thumbKey, /^thumbnails\/course_abc\/ia_\d+_[a-f0-9]{8}_cover\.webp$/);
  assert.equal(isArchiveObjectKey(thumbKey), true);
  assert.equal(isPublicArchiveImageKey(thumbKey), true);
  assert.ok(buildPublicImageAccessPath(thumbKey, 'cover.webp').startsWith('/api/tigris/public-image?key='));

  const avatarKey = buildArchiveObjectKey('avatar', 'user_9', '', 'me.png');
  assert.equal(isPublicArchiveImageKey(avatarKey), true);
  assert.equal(isPublicArchiveImageKey('courses/c1/ia_123_abc_pic.png'), false);
  assert.equal(isArchiveObjectKey('courses/../ia_123_abc_evil.pdf'), false);
  assert.equal(isArchiveObjectKey('courses/c1/12345_old_b2.mp4'), false);

  assert.equal(validateArchiveUploadFile('course_file', 'guide.pdf', 1024, 'application/pdf').mimeType, 'application/pdf');
  assert.equal(validateArchiveUploadFile('course_file', 'pack.zip', 2048, 'application/zip').mimeType, 'application/zip');
  assert.equal(validateArchiveUploadFile('thumbnail', 'cover.png', 2048, 'image/png').mimeType, 'image/png');
  assert.throws(() => validateArchiveUploadFile('course_file', 'bad.html', 1024, 'text/html'));
  assert.throws(() => validateArchiveUploadFile('thumbnail', 'vector.svg', 1024, 'image/svg+xml'));
  assert.throws(() => validateArchiveUploadFile('skill_demo', 'not_video.pdf', 1024, 'application/pdf'));

  assert.equal(normalizeHttpsBaseUrlServer('https://my-proxy.workers.dev///'), 'https://my-proxy.workers.dev');
  assert.equal(normalizeHttpsBaseUrlServer('http://insecure.example.com'), '');

  const signed = createArchiveProxyToken('super-secret', {
    m: 'g',
    k: coursePdfKey,
    fn: 'syllabus.pdf',
    d: 'inline',
    ct: 'application/pdf',
    ttlSeconds: 9000, // 2.5h
    nowSeconds: 1_700_000_000,
  });
  assert.equal(signed.expiresIn, 9000);
  assert.equal(signed.expiresAt, 1_700_009_000);
  const [payloadB64, sigHex] = signed.token.split('.');
  assert.ok(payloadB64.length > 10);
  assert.match(sigHex, /^[a-f0-9]{64}$/);
  assert.ok(buildArchiveProxyUrl('https://my-proxy.workers.dev', 'g', signed.token).startsWith('https://my-proxy.workers.dev/f?t='));
  assert.ok(buildArchiveProxyUrl('https://my-proxy.workers.dev', 'p', signed.token).startsWith('https://my-proxy.workers.dev/u?t='));
  assert.ok(buildArchiveProxyUrl('https://my-proxy.workers.dev', 'x', signed.token).startsWith('https://my-proxy.workers.dev/d?t='));

  const capped = createArchiveProxyToken('super-secret', {
    m: 'g',
    k: coursePdfKey,
    ttlSeconds: 999_999,
    nowSeconds: 1_700_000_000,
  });
  assert.equal(capped.expiresIn, 10_800); // 3h hard cap
});

test('resolveEffectiveStorageProvider falls back to b2 when PROXY secret is absent and keeps archive when PROXY is set', () => {
  const prevProxy = process.env.PROXY;
  const prevCfSecret = process.env.CF_ARCHIVE_PROXY_SECRET;
  const prevLegacy = process.env.PROXY_SECRET;
  const fakeB2 = {
    configured: true,
    accessKeyId: 'key',
    secretAccessKey: 'secret',
    bucket: 'bucket',
    endpoint: 'https://s3.us-east-005.backblazeb2.com',
    region: 'us-east-005',
    cdnBaseUrl: 'https://cdn.luffi.tech',
  };
  try {
    delete process.env.PROXY;
    delete process.env.CF_ARCHIVE_PROXY_SECRET;
    delete process.env.PROXY_SECRET;
    assert.equal(
      resolveEffectiveStorageProvider({ provider: 'archive', cfWorkerBaseUrl: 'https://example.workers.dev' }, fakeB2),
      'b2'
    );

    process.env.PROXY = 'test-proxy-secret';
    assert.equal(
      resolveEffectiveStorageProvider({ provider: 'archive', cfWorkerBaseUrl: 'https://example.workers.dev' }, fakeB2),
      'archive'
    );
    assert.equal(
      resolveEffectiveStorageProvider({ provider: 'b2', cfWorkerBaseUrl: 'https://example.workers.dev' }, fakeB2),
      'b2'
    );
  } finally {
    if (prevProxy === undefined) delete process.env.PROXY;
    else process.env.PROXY = prevProxy;
    if (prevCfSecret === undefined) delete process.env.CF_ARCHIVE_PROXY_SECRET;
    else process.env.CF_ARCHIVE_PROXY_SECRET = prevCfSecret;
    if (prevLegacy === undefined) delete process.env.PROXY_SECRET;
    else process.env.PROXY_SECRET = prevLegacy;
  }
});
