import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCdnDownloadUrl,
  buildCompleteMultipartXml,
  buildTigrisVirtualHost,
  computeMultipartPartSize,
  createTigrisPresignedUrl,
  isSafeTigrisObjectKey,
  isSafeUploadId,
  parseMultipartUploadId,
  resolveTigrisConfig,
  sanitizeUploadFilename,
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

test('Object key validator blocks traversal and non-video namespaces', () => {
  assert.equal(isSafeTigrisObjectKey('skill-demos/uid_1/123_demo.mp4'), true);
  assert.equal(isSafeTigrisObjectKey('courses/course_9/123_lesson.webm'), true);
  assert.equal(isSafeTigrisObjectKey('thumbnails/course_9/123_cover.png'), false);
  assert.equal(isSafeTigrisObjectKey('avatars/uid_1/123_pic.jpg'), false);
  assert.equal(isSafeTigrisObjectKey('skill-demos/../secret/file.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('/skill-demos/uid_1/demo.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('skill-demos//uid_1/demo.mp4'), false);
  assert.equal(isSafeTigrisObjectKey('private-root/uid_1/demo.mp4'), false);
});

test('Upload validation accepts only video files (including > 4.5 MB) and rejects non-videos', () => {
  const validDemo = validateUploadFile('skill_demo', 'my demo video.mp4', 85 * 1024 * 1024, 'video/mp4');
  assert.equal(validDemo.safeFilename, 'my_demo_video.mp4');
  assert.equal(validDemo.mimeType, 'video/mp4');

  const validCourseVideo = validateUploadFile('course_file', 'lecture_01.mov', 120 * 1024 * 1024, 'video/quicktime');
  assert.equal(validCourseVideo.mimeType, 'video/quicktime');

  assert.throws(() => validateUploadFile('skill_demo', 'evil.html', 1024, 'text/html'));
  assert.throws(() => validateUploadFile('skill_demo', 'vector.svg', 1024, 'image/svg+xml'));
  assert.throws(() => validateUploadFile('course_file', 'notes.pdf', 1024, 'application/pdf'));
  assert.throws(() => validateUploadFile('course_file', 'archive.zip', 1024, 'application/zip'));
  assert.throws(() => validateUploadFile('course_file', 'cover.png', 1024, 'image/png'));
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
