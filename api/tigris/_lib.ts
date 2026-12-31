import crypto from 'crypto';
import {
  HttpError,
  checkCourseAccess,
  handleOptions,
  jsonResponse,
  listFirestoreCollection,
  readFirestoreDoc,
  verifyCaller,
  type CoursePrivateFileSummary,
} from '../course-files/_lib.js';

export { handleOptions };

const OWNER_EMAIL = 'tanishqlalwani202@gmail.com';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_OBJECT_KEY_RE = /^(skill-demos|courses|swap-videos|thumbnails|avatars|certificates)\/[a-zA-Z0-9._/-]{1,260}$/;
const SAFE_ARCHIVE_OBJECT_KEY_RE = /^(skill-demos|courses|swap-videos|thumbnails|avatars|certificates)\/[a-zA-Z0-9._/-]{1,260}$/;
const ARCHIVE_OBJECT_KEY_RE = /^(skill-demos|courses|swap-videos|thumbnails|avatars|certificates)\/([^/]+)\/ia_([a-zA-Z0-9._-]{1,200})$/;
const PUBLIC_IMAGE_ARCHIVE_KEY_RE = /^(thumbnails|avatars|certificates)\/([^/]+)\/ia_([a-zA-Z0-9._-]{1,200})\.(png|jpe?g|webp|gif)$/i;
const PUBLIC_IMAGE_ANY_KEY_RE = /^(thumbnails|avatars|certificates)\/([^/]+)\/([a-zA-Z0-9._-]{1,200})\.(png|jpe?g|webp|gif)$/i;

const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv']);
const ALLOWED_ARCHIVE_EXTENSIONS = new Set([
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mkv',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.pdf',
  '.zip',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.xls',
  '.xlsx',
  '.txt',
  '.csv',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
]);
const ALLOWED_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const BLOCKED_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.svg',
  '.js',
  '.mjs',
  '.cjs',
  '.php',
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
]);

const MAX_SINGLE_PUT_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB single-upload limit
const UPLOAD_EXPIRES_SECONDS = 600; // 10 minutes
const ARCHIVE_UPLOAD_EXPIRES_SECONDS = 900; // 15 minutes
const DEFAULT_ARCHIVE_LINK_TTL_SECONDS = 9000; // 2.5 hours (default inside 2–3h window)
const MIN_ARCHIVE_LINK_TTL_SECONDS = 3600; // 1 hour floor
const MAX_ARCHIVE_LINK_TTL_SECONDS = 10800; // 3 hours hard cap
const DOWNLOAD_EXPIRES_SECONDS = 900; // 15 minutes for B2 presigned fallback

export type TigrisUploadPurpose =
  | 'skill_demo'
  | 'course_file'
  | 'swap_video'
  | 'thumbnail'
  | 'avatar'
  | 'certificate';
export type VideoServerProvider = 'b2' | 'archive';

export interface ActiveVideoServerConfig {
  provider: VideoServerProvider;
  cfWorkerBaseUrl: string;
}

export interface TigrisConfig {
  configured: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  endpoint: string;
  region: string;
  cdnBaseUrl: string;
}

const DEFAULT_STORAGE_ACCESS_KEY_ID = '0055348d8aeebf00000000002';
const DEFAULT_STORAGE_BUCKET = 'skillswapknackbithere';
const DEFAULT_STORAGE_ENDPOINT = 'https://s3.us-east-005.backblazeb2.com';
const DEFAULT_STORAGE_REGION = 'us-east-005';
const DEFAULT_STORAGE_CDN_URL = 'https://cdn.luffi.tech';

const B2_S3_REGION_RE = /^[a-z]{2}-[a-z]+-\d{3}$/;

export function resolveTigrisConfig(): TigrisConfig {
  const accessKeyId = (
    process.env.B2_KEY_ID ||
    DEFAULT_STORAGE_ACCESS_KEY_ID
  ).trim();
  const secretAccessKey = (
    process.env.ACCESS ||
    process.env.B2_APPLICATION_KEY ||
    ''
  ).trim();
  const bucket = (
    process.env.B2_BUCKET ||
    DEFAULT_STORAGE_BUCKET
  )
    .trim()
    .toLowerCase();
  const rawEndpoint = (
    process.env.B2_ENDPOINT ||
    DEFAULT_STORAGE_ENDPOINT
  )
    .trim()
    .replace(/\/+$/, '');
  const endpoint = /^https:\/\//i.test(rawEndpoint) ? rawEndpoint : DEFAULT_STORAGE_ENDPOINT;
  const endpointRegionMatch = endpoint.match(/s3\.([a-z0-9-]+)\.backblazeb2\.com/i);
  const envRegion = (process.env.B2_REGION || '').trim().toLowerCase();
  const region =
    (endpointRegionMatch ? endpointRegionMatch[1].toLowerCase() : '') ||
    (B2_S3_REGION_RE.test(envRegion) ? envRegion : '') ||
    DEFAULT_STORAGE_REGION;
  const rawCdn = (
    process.env.VIDEO_CDN_URL ||
    process.env.B2_CDN_URL ||
    DEFAULT_STORAGE_CDN_URL
  )
    .trim()
    .replace(/\/+$/, '');
  const cdnBaseUrl = /^https:\/\//i.test(rawCdn) ? rawCdn : DEFAULT_STORAGE_CDN_URL;

  return {
    configured: Boolean(accessKeyId && secretAccessKey && bucket),
    accessKeyId,
    secretAccessKey,
    bucket,
    endpoint,
    region,
    cdnBaseUrl,
  };
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeObjectKeyPath(key: string): string {
  return key
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function hmacSha256(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function getSigningKey(secretAccessKey: string, dateStamp: string, region: string, service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function toAmzDate(now: Date): { amzDate: string; dateStamp: string } {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function buildTigrisVirtualHost(bucket: string, endpoint: string): {
  host: string;
  origin: string;
} {
  const cleanBucket = bucket.trim().toLowerCase();
  const parsed = new URL(endpoint);
  const rawHost = parsed.host.toLowerCase();
  const host = rawHost.startsWith(`${cleanBucket}.`)
    ? rawHost
    : `${cleanBucket}.${rawHost}`;
  return { host, origin: `${parsed.protocol}//${host}` };
}

/**
 * Generates an AWS SigV4 presigned URL using Tigris virtual-hosted-style addressing.
 * Zero external dependencies — works on both Express/Node and Vercel Serverless.
 */
export function createTigrisPresignedUrl(params: {
  config: TigrisConfig;
  method: 'PUT' | 'GET' | 'DELETE';
  key: string;
  expiresInSeconds: number;
  extraQuery?: Record<string, string>;
  now?: Date;
}): string {
  const { config, method, key, expiresInSeconds, extraQuery = {}, now = new Date() } = params;
  const { host, origin } = buildTigrisVirtualHost(config.bucket, config.endpoint);
  const { amzDate, dateStamp } = toAmzDate(now);
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalUri = `/${encodeObjectKeyPath(key)}`;

  const queryEntries: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${config.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresInSeconds)],
    ['X-Amz-SignedHeaders', 'host'],
    ...Object.entries(extraQuery),
  ];

  const canonicalQueryString = queryEntries
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
    )
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getSigningKey(config.secretAccessKey, dateStamp, config.region);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  return `${origin}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}

export function sanitizeUploadFilename(raw: string): string {
  const base = (raw || `file_${Date.now()}.bin`)
    .split(/[\\/]/)
    .pop()!
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '');
  return (base || `file_${Date.now()}.bin`).slice(0, 140);
}

export function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

export function isSafeTigrisObjectKey(key: string): boolean {
  const trimmed = (key || '').trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//') || trimmed.startsWith('/')) {
    return false;
  }
  return SAFE_OBJECT_KEY_RE.test(trimmed);
}

function inferMimeType(filename: string, provided?: string): string {
  const cleanProvided = (provided || '').trim().toLowerCase();
  if (/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(cleanProvided) && !cleanProvided.includes('svg') && !cleanProvided.includes('html')) {
    return cleanProvided;
  }
  switch (getFileExtension(filename)) {
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mov':
      return 'video/quicktime';
    case '.m4v':
      return 'video/x-m4v';
    case '.mkv':
      return 'video/x-matroska';
    case '.pdf':
      return 'application/pdf';
    case '.zip':
      return 'application/zip';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
      return 'audio/mp4';
    case '.ogg':
      return 'audio/ogg';
    default:
      return 'application/octet-stream';
  }
}

export function validateUploadFile(
  purpose: TigrisUploadPurpose,
  rawFilename: string,
  size: number,
  contentType?: string
): { safeFilename: string; ext: string; mimeType: string } {
  const safeFilename = sanitizeUploadFilename(rawFilename);
  const ext = getFileExtension(safeFilename);

  if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
    throw new HttpError(400, 'This file type is not permitted for security reasons.');
  }
  if (!Number.isFinite(size) || size <= 0) {
    throw new HttpError(400, 'File size must be a positive number.');
  }

  if (purpose === 'skill_demo' || purpose === 'swap_video') {
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      throw new HttpError(400, 'Video must be an MP4, WebM, MOV, M4V, or MKV file.');
    }
  } else if (purpose === 'thumbnail' || purpose === 'avatar' || purpose === 'certificate') {
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
      throw new HttpError(400, 'Image must be a PNG, JPG, JPEG, WebP, or GIF file.');
    }
  } else if (!ALLOWED_ARCHIVE_EXTENSIONS.has(ext)) {
    throw new HttpError(
      400,
      'Unsupported file type. Allowed: videos, audio, images, PDF, ZIP, Office docs, TXT, CSV, and Markdown.'
    );
  }
  if (size > MAX_SINGLE_PUT_BYTES) {
    throw new HttpError(413, 'File exceeds the 5 GB single-upload limit.');
  }

  return { safeFilename, ext, mimeType: inferMimeType(safeFilename, contentType) };
}

function buildGeneratedObjectKey(
  purpose: TigrisUploadPurpose,
  uid: string,
  scopeId: string,
  safeFilename: string
): string {
  const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  switch (purpose) {
    case 'skill_demo':
      return `skill-demos/${uid}/${stamp}_${safeFilename}`;
    case 'swap_video':
      return `swap-videos/${scopeId}/${stamp}_${safeFilename}`;
    case 'thumbnail':
      return `thumbnails/${scopeId || uid}/${stamp}_${safeFilename}`;
    case 'avatar':
      return `avatars/${uid}/${stamp}_${safeFilename}`;
    case 'certificate':
      return `certificates/${scopeId || uid}/${stamp}_${safeFilename}`;
    default:
      return `courses/${scopeId}/${stamp}_${safeFilename}`;
  }
}

export function buildTigrisAccessPath(key: string, filename?: string): string {
  const base = `/api/tigris/presign-download?key=${encodeURIComponent(key)}`;
  return filename ? `${base}&filename=${encodeURIComponent(filename)}` : base;
}

export function buildPublicImageAccessPath(key: string, filename?: string): string {
  const base = `/api/tigris/public-image?key=${encodeURIComponent(key)}`;
  return filename ? `${base}&filename=${encodeURIComponent(filename)}` : base;
}

export function normalizeHttpsBaseUrlServer(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return '';
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`.slice(0, 500);
  } catch {
    return '';
  }
}

export function isSafeArchiveObjectKey(key: string): boolean {
  const trimmed = (key || '').trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//') || trimmed.startsWith('/')) {
    return false;
  }
  return SAFE_ARCHIVE_OBJECT_KEY_RE.test(trimmed);
}

export function isArchiveObjectKey(key: string): boolean {
  const trimmed = (key || '').trim();
  return isSafeArchiveObjectKey(trimmed) && ARCHIVE_OBJECT_KEY_RE.test(trimmed);
}

export function isPublicArchiveImageKey(key: string): boolean {
  const trimmed = (key || '').trim();
  return isSafeArchiveObjectKey(trimmed) && PUBLIC_IMAGE_ARCHIVE_KEY_RE.test(trimmed);
}

export function isPublicImageObjectKey(key: string): boolean {
  const trimmed = (key || '').trim();
  return isSafeArchiveObjectKey(trimmed) && PUBLIC_IMAGE_ANY_KEY_RE.test(trimmed);
}

export function buildArchiveObjectKey(
  purpose: TigrisUploadPurpose,
  uid: string,
  scopeId: string,
  safeFilename: string
): string {
  const stamp = `ia_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  switch (purpose) {
    case 'skill_demo':
      return `skill-demos/${uid}/${stamp}_${safeFilename}`;
    case 'swap_video':
      return `swap-videos/${scopeId}/${stamp}_${safeFilename}`;
    case 'thumbnail':
      return `thumbnails/${scopeId || uid}/${stamp}_${safeFilename}`;
    case 'avatar':
      return `avatars/${uid}/${stamp}_${safeFilename}`;
    case 'certificate':
      return `certificates/${scopeId || uid}/${stamp}_${safeFilename}`;
    default:
      return `courses/${scopeId}/${stamp}_${safeFilename}`;
  }
}

const DEFAULT_CF_ARCHIVE_WORKER_URL = 'https://nameless-bar-9553.tanishqlalwani1.workers.dev';

export function getArchiveProxySecret(): string {
  return (
    process.env.CF_ARCHIVE_PROXY_SECRET ||
    process.env.PROXY ||
    process.env.PROXY_SECRET ||
    ''
  ).trim();
}

export function getArchiveLinkTtlSeconds(): number {
  const raw = Number(process.env.CF_ARCHIVE_TTL_SECONDS || '');
  if (!Number.isFinite(raw) || raw <= 0) {
    return DEFAULT_ARCHIVE_LINK_TTL_SECONDS;
  }
  return Math.max(
    MIN_ARCHIVE_LINK_TTL_SECONDS,
    Math.min(MAX_ARCHIVE_LINK_TTL_SECONDS, Math.floor(raw))
  );
}

export function validateArchiveUploadFile(
  purpose: TigrisUploadPurpose,
  rawFilename: string,
  size: number,
  contentType?: string
): { safeFilename: string; ext: string; mimeType: string } {
  const safeFilename = sanitizeUploadFilename(rawFilename);
  const ext = getFileExtension(safeFilename);

  if (!ext || BLOCKED_EXTENSIONS.has(ext)) {
    throw new HttpError(400, 'This file type is not permitted for security reasons.');
  }
  if (!Number.isFinite(size) || size <= 0) {
    throw new HttpError(400, 'File size must be a positive number.');
  }
  if (size > MAX_SINGLE_PUT_BYTES) {
    throw new HttpError(413, 'File exceeds the 5 GB single-upload limit.');
  }

  if (purpose === 'skill_demo' || purpose === 'swap_video') {
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      throw new HttpError(400, 'Video must be an MP4, WebM, MOV, M4V, or MKV file.');
    }
  } else if (purpose === 'thumbnail' || purpose === 'avatar' || purpose === 'certificate') {
    if (!ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
      throw new HttpError(400, 'Image must be a PNG, JPG, JPEG, WebP, or GIF file.');
    }
  } else if (!ALLOWED_ARCHIVE_EXTENSIONS.has(ext)) {
    throw new HttpError(
      400,
      'Unsupported file type. Allowed: videos, audio, images, PDF, ZIP, Office docs, TXT, CSV, and Markdown.'
    );
  }

  return { safeFilename, ext, mimeType: inferMimeType(safeFilename, contentType) };
}

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export interface ArchiveProxyTokenPayload {
  m: 'g' | 'p' | 'x';
  k: string;
  e: number;
  fn?: string;
  d?: 'inline' | 'attachment';
  ct?: string;
}

export function createArchiveProxyToken(
  secret: string,
  payload: Omit<ArchiveProxyTokenPayload, 'e'> & { ttlSeconds: number; nowSeconds?: number }
): { token: string; expiresAt: number; expiresIn: number } {
  const nowSeconds = Math.floor(payload.nowSeconds ?? Date.now() / 1000);
  const expiresIn = Math.max(
    60,
    Math.min(MAX_ARCHIVE_LINK_TTL_SECONDS, Math.floor(payload.ttlSeconds))
  );
  const expiresAt = nowSeconds + expiresIn;
  const body: ArchiveProxyTokenPayload = {
    m: payload.m,
    k: payload.k,
    e: expiresAt,
    ...(payload.fn ? { fn: payload.fn } : {}),
    ...(payload.d ? { d: payload.d } : {}),
    ...(payload.ct ? { ct: payload.ct } : {}),
  };
  const payloadB64 = toBase64Url(JSON.stringify(body));
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64, 'utf8')
    .digest('hex');
  return {
    token: `${payloadB64}.${sig}`,
    expiresAt,
    expiresIn,
  };
}

export function buildArchiveProxyUrl(
  cfWorkerBaseUrl: string,
  mode: 'g' | 'p' | 'x',
  token: string
): string {
  const base = normalizeHttpsBaseUrlServer(cfWorkerBaseUrl);
  const route = mode === 'p' ? '/u' : mode === 'x' ? '/d' : '/f';
  return `${base}${route}?t=${encodeURIComponent(token)}`;
}

export function resolveEffectiveStorageProvider(
  active: ActiveVideoServerConfig,
  tigrisConfig: TigrisConfig = resolveTigrisConfig()
): VideoServerProvider {
  if (active.provider === 'b2') return 'b2';
  const archiveReady = Boolean(active.cfWorkerBaseUrl && getArchiveProxySecret());
  if (!archiveReady && tigrisConfig.configured) {
    return 'b2';
  }
  return 'archive';
}

export async function readActiveVideoServerConfig(idToken: string): Promise<ActiveVideoServerConfig> {
  const defaultWorkerUrl =
    normalizeHttpsBaseUrlServer(process.env.CF_ARCHIVE_WORKER_URL || '') ||
    DEFAULT_CF_ARCHIVE_WORKER_URL;
  try {
    const doc = await readFirestoreDoc('platformSettings/videoServer', idToken);
    if (!doc) {
      return {
        provider: 'archive',
        cfWorkerBaseUrl: defaultWorkerUrl,
      };
    }
    const rawProvider = String(doc.provider || 'archive').trim().toLowerCase();
    const provider: VideoServerProvider = rawProvider === 'b2' ? 'b2' : 'archive';
    const cfWorkerBaseUrl =
      normalizeHttpsBaseUrlServer(
        typeof doc.cfWorkerBaseUrl === 'string' ? doc.cfWorkerBaseUrl : ''
      ) || defaultWorkerUrl;
    return { provider, cfWorkerBaseUrl };
  } catch {
    return {
      provider: 'archive',
      cfWorkerBaseUrl: defaultWorkerUrl,
    };
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function runVideoServerDiagnostics(params: {
  target: 'all' | 'active' | 'b2' | 'archive';
  activeConfig: ActiveVideoServerConfig;
}): Promise<{
  ok: true;
  activeProvider: VideoServerProvider;
  target: string;
  b2?: {
    checked: true;
    ok: boolean;
    configured: boolean;
    bucket: string;
    latencyMs: number;
    status: number | null;
    corsReady: boolean | null;
    detail: string;
  };
  archive?: {
    checked: true;
    ok: boolean;
    workerConfigured: boolean;
    proxySecretConfiguredOnApp: boolean;
    workerBucketSet: boolean | null;
    workerCredentialsSet: boolean | null;
    workerSecretSet: boolean | null;
    linkTtlSeconds: number;
    latencyMs: number;
    status: number | null;
    detail: string;
  };
  summaryLines: string[];
}> {
  const { activeConfig, target } = params;
  const checkB2 = target === 'all' || target === 'b2' || (target === 'active' && activeConfig.provider === 'b2');
  const checkArchive =
    target === 'all' || target === 'archive' || (target === 'active' && activeConfig.provider === 'archive');

  const summaryLines: string[] = [
    `Active storage backend: ${activeConfig.provider === 'archive' ? 'Internet Archive (CF Proxy)' : 'Backblaze B2'}`,
  ];

  let b2Report:
    | {
        checked: true;
        ok: boolean;
        configured: boolean;
        bucket: string;
        latencyMs: number;
        status: number | null;
        corsReady: boolean | null;
        detail: string;
      }
    | undefined;

  if (checkB2) {
    const config = resolveTigrisConfig();
    const start = Date.now();
    if (!config.configured) {
      b2Report = {
        checked: true,
        ok: false,
        configured: false,
        bucket: config.bucket,
        latencyMs: Date.now() - start,
        status: null,
        corsReady: null,
        detail: 'Missing ACCESS (B2 application key) env var on this server.',
      };
      summaryLines.push('[B2] FAIL — ACCESS secret env var is not set on this server.');
    } else {
      try {
        const basic = Buffer.from(`${config.accessKeyId}:${config.secretAccessKey}`, 'utf8').toString('base64');
        const authRes = await fetchWithTimeout(
          'https://api.backblazeb2.com/b2api/v2/b2_authorize_account',
          { method: 'GET', headers: { Authorization: `Basic ${basic}` } },
          8000
        );
        const latencyMs = Date.now() - start;
        if (!authRes.ok) {
          b2Report = {
            checked: true,
            ok: false,
            configured: true,
            bucket: config.bucket,
            latencyMs,
            status: authRes.status,
            corsReady: null,
            detail: `Backblaze authorization returned HTTP ${authRes.status}.`,
          };
          summaryLines.push(`[B2] FAIL — HTTP ${authRes.status} from b2_authorize_account (${latencyMs}ms).`);
        } else {
          const authData = (await authRes.json()) as {
            accountId: string;
            apiUrl: string;
            authorizationToken: string;
            allowed?: { bucketId?: string | null; bucketName?: string | null; capabilities?: string[] };
          };
          let corsReady: boolean | null = null;
          let bucketFound = Boolean(authData.allowed?.bucketId);
          if (authData.apiUrl && authData.authorizationToken) {
            const listRes = await fetchWithTimeout(
              `${authData.apiUrl}/b2api/v2/b2_list_buckets`,
              {
                method: 'POST',
                headers: {
                  Authorization: authData.authorizationToken,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({ accountId: authData.accountId, bucketName: config.bucket }),
              },
              8000
            ).catch(() => null);
            if (listRes?.ok) {
              const listData = (await listRes.json()) as {
                buckets?: Array<{ bucketName?: string; corsRules?: B2CorsRule[] }>;
              };
              const bucket = (listData.buckets || []).find(
                (b) => (b.bucketName || '').toLowerCase() === config.bucket.toLowerCase()
              );
              bucketFound = Boolean(bucket);
              const rules = Array.isArray(bucket?.corsRules) ? bucket.corsRules : [];
              corsReady = rules.some(
                (r) =>
                  (r.allowedOrigins || []).includes('*') &&
                  (r.allowedOperations || []).includes('s3_put') &&
                  (r.exposeHeaders || []).map((h) => h.toLowerCase()).includes('etag')
              );
            }
          }
          const detail = bucketFound
            ? `Authorized OK (${latencyMs}ms), bucket "${config.bucket}" reachable${corsReady === true ? ', CORS ready' : corsReady === false ? ', CORS rule missing ETag/s3_put' : ''}.`
            : `Authorized OK (${latencyMs}ms), but bucket "${config.bucket}" was not listed.`;
          b2Report = {
            checked: true,
            ok: bucketFound,
            configured: true,
            bucket: config.bucket,
            latencyMs,
            status: authRes.status,
            corsReady,
            detail,
          };
          summaryLines.push(`[B2] ${bucketFound ? 'OK' : 'WARN'} — ${detail}`);
        }
      } catch (err) {
        const latencyMs = Date.now() - start;
        const msg = err instanceof Error ? err.message : 'Connection failed';
        b2Report = {
          checked: true,
          ok: false,
          configured: true,
          bucket: config.bucket,
          latencyMs,
          status: null,
          corsReady: null,
          detail: `Connection error: ${msg}`,
        };
        summaryLines.push(`[B2] FAIL — ${msg} (${latencyMs}ms).`);
      }
    }
  }

  let archiveReport:
    | {
        checked: true;
        ok: boolean;
        workerConfigured: boolean;
        proxySecretConfiguredOnApp: boolean;
        workerBucketSet: boolean | null;
        workerCredentialsSet: boolean | null;
        workerSecretSet: boolean | null;
        linkTtlSeconds: number;
        latencyMs: number;
        status: number | null;
        detail: string;
      }
    | undefined;

  if (checkArchive) {
    const start = Date.now();
    const baseUrl = activeConfig.cfWorkerBaseUrl;
    const proxySecretConfiguredOnApp = Boolean(getArchiveProxySecret());
    const linkTtlSeconds = getArchiveLinkTtlSeconds();
    if (!baseUrl) {
      archiveReport = {
        checked: true,
        ok: false,
        workerConfigured: false,
        proxySecretConfiguredOnApp,
        workerBucketSet: null,
        workerCredentialsSet: null,
        workerSecretSet: null,
        linkTtlSeconds,
        latencyMs: 0,
        status: null,
        detail: 'No Cloudflare Worker URL set yet. Run /serverswitch archive https://your-worker.workers.dev',
      };
      summaryLines.push(
        `[Archive/CF] FAIL — Worker URL not set (app PROXY / CF_ARCHIVE_PROXY_SECRET: ${proxySecretConfiguredOnApp ? 'set' : 'MISSING'}).`
      );
    } else {
      try {
        const healthRes = await fetchWithTimeout(`${baseUrl}/health`, { method: 'GET' }, 8000);
        const latencyMs = Date.now() - start;
        if (!healthRes.ok) {
          archiveReport = {
            checked: true,
            ok: false,
            workerConfigured: true,
            proxySecretConfiguredOnApp,
            workerBucketSet: null,
            workerCredentialsSet: null,
            workerSecretSet: null,
            linkTtlSeconds,
            latencyMs,
            status: healthRes.status,
            detail: `Worker /health returned HTTP ${healthRes.status}.`,
          };
          summaryLines.push(`[Archive/CF] FAIL — HTTP ${healthRes.status} from ${baseUrl}/health (${latencyMs}ms).`);
        } else {
          const data = (await healthRes.json().catch(() => ({}))) as {
            ok?: boolean;
            configured?: boolean;
            bucketSet?: boolean;
            credentialsSet?: boolean;
            secretSet?: boolean;
            maxTtlSeconds?: number;
          };
          const workerReady = Boolean(data.configured) && proxySecretConfiguredOnApp;
          const ttlHrs = (linkTtlSeconds / 3600).toFixed(1).replace(/\.0$/, '');
          const parts = [
            `HTTP 200 (${latencyMs}ms)`,
            `bucket: ${data.bucketSet ? 'set' : 'MISSING'}`,
            `IA keys: ${data.credentialsSet ? 'set' : 'MISSING'}`,
            `worker secret: ${data.secretSet ? 'set' : 'MISSING'}`,
            `app secret: ${proxySecretConfiguredOnApp ? 'set' : 'MISSING'}`,
            `link expiry: ${ttlHrs}h`,
          ];
          const detail = parts.join(' · ');
          archiveReport = {
            checked: true,
            ok: workerReady,
            workerConfigured: true,
            proxySecretConfiguredOnApp,
            workerBucketSet: typeof data.bucketSet === 'boolean' ? data.bucketSet : null,
            workerCredentialsSet: typeof data.credentialsSet === 'boolean' ? data.credentialsSet : null,
            workerSecretSet: typeof data.secretSet === 'boolean' ? data.secretSet : null,
            linkTtlSeconds,
            latencyMs,
            status: healthRes.status,
            detail,
          };
          summaryLines.push(`[Archive/CF] ${workerReady ? 'OK' : 'FAIL'} — ${detail}`);
        }
      } catch (err) {
        const latencyMs = Date.now() - start;
        const msg = err instanceof Error ? err.message : 'Unreachable';
        archiveReport = {
          checked: true,
          ok: false,
          workerConfigured: true,
          proxySecretConfiguredOnApp,
          workerBucketSet: null,
          workerCredentialsSet: null,
          workerSecretSet: null,
          linkTtlSeconds,
          latencyMs,
          status: null,
          detail: `Could not reach Worker /health: ${msg}`,
        };
        summaryLines.push(`[Archive/CF] FAIL — Worker /health unreachable (${msg}, ${latencyMs}ms).`);
      }
    }
  }

  return {
    ok: true,
    activeProvider: activeConfig.provider,
    target,
    ...(b2Report ? { b2: b2Report } : {}),
    ...(archiveReport ? { archive: archiveReport } : {}),
    summaryLines,
  };
}

async function isCallerAdmin(caller: { uid: string; email: string; emailVerified: boolean; idToken: string }): Promise<boolean> {
  if (caller.emailVerified && caller.email === OWNER_EMAIL) return true;
  const adminDoc = await readFirestoreDoc(`admins/${caller.uid}`, caller.idToken);
  return Boolean(adminDoc);
}

async function isSwapMemberVerifiedOnServer(
  uid: string,
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string }
): Promise<boolean> {
  if (!uid || !SAFE_ID_RE.test(uid)) return false;
  if (uid === caller.uid && caller.emailVerified && caller.email === OWNER_EMAIL) {
    return true;
  }
  const verifiedDoc = await readFirestoreDoc(`verifiedMembers/${uid}`, caller.idToken).catch(() => null);
  if (verifiedDoc && verifiedDoc.verified === true) {
    return true;
  }
  if (uid === caller.uid) {
    if (await isCallerAdmin(caller)) return true;
    const demoDoc = await readFirestoreDoc(`skillVerifications/${uid}`, caller.idToken).catch(() => null);
    if (demoDoc && demoDoc.status === 'approved') {
      return true;
    }
  }
  return false;
}

async function checkSwapVideoAccess(
  conversationId: string,
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string }
): Promise<void> {
  if (!SAFE_ID_RE.test(conversationId)) {
    throw new HttpError(400, 'Invalid conversation scope for video swap.');
  }
  const convDoc = await readFirestoreDoc(`conversations/${conversationId}`, caller.idToken);
  if (!convDoc) {
    throw new HttpError(404, 'Conversation not found.');
  }
  const participantA = typeof convDoc.participantA === 'string' ? convDoc.participantA : '';
  const participantB = typeof convDoc.participantB === 'string' ? convDoc.participantB : '';
  const participantIds = Array.isArray(convDoc.participantIds) ? convDoc.participantIds : [];
  const isParticipant =
    caller.uid === participantA ||
    caller.uid === participantB ||
    participantIds.includes(caller.uid);

  const callerAdmin = await isCallerAdmin(caller);
  if (!isParticipant && !callerAdmin) {
    throw new HttpError(403, 'You are not a participant in this conversation.');
  }

  if (typeof convDoc.blockedBy === 'string' && convDoc.blockedBy.trim() !== '') {
    throw new HttpError(403, 'Video swaps are disabled while this conversation is blocked.');
  }

  if (callerAdmin && !isParticipant) {
    return;
  }

  const [aVerified, bVerified] = await Promise.all([
    isSwapMemberVerifiedOnServer(participantA, caller),
    isSwapMemberVerifiedOnServer(participantB, caller),
  ]);
  if (!aVerified || !bVerified) {
    throw new HttpError(
      403,
      'Video swaps in Messages are only allowed when both people are verified members.'
    );
  }
}

async function assertKeyReadAccess(
  key: string,
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string }
): Promise<void> {
  if (!isSafeTigrisObjectKey(key) && !isArchiveObjectKey(key)) {
    throw new HttpError(400, 'Invalid storage object key.');
  }
  const parts = key.split('/');
  const namespace = parts[0];
  const scopeId = parts[1] || '';

  if (namespace === 'skill-demos') {
    if (caller.uid === scopeId) return;
    if (await isCallerAdmin(caller)) return;
    throw new HttpError(403, 'You are not authorized to view this private skill demo.');
  }

  if (namespace === 'swap-videos') {
    await checkSwapVideoAccess(scopeId, caller);
    return;
  }

  if (namespace === 'courses') {
    if (!SAFE_ID_RE.test(scopeId)) {
      throw new HttpError(400, 'Invalid course scope in object key.');
    }
    const access = await checkCourseAccess(scopeId, caller);
    if (!access.canDownload) {
      throw new HttpError(403, 'Purchase or enroll in this course to access this private file.');
    }
    return;
  }

  // `thumbnails`, `avatars`, and `certificates` are readable by any authenticated SkillSwap member
}

async function assertKeyUploadAccess(
  key: string,
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string }
): Promise<void> {
  if (!isSafeTigrisObjectKey(key) && !isArchiveObjectKey(key)) {
    throw new HttpError(400, 'Invalid storage object key.');
  }
  const parts = key.split('/');
  const namespace = parts[0];
  const scopeId = parts[1] || '';

  if (namespace === 'skill-demos' || namespace === 'avatars') {
    if (caller.uid === scopeId) return;
    throw new HttpError(403, 'You can only upload to your own files.');
  }

  if (namespace === 'swap-videos') {
    await checkSwapVideoAccess(scopeId, caller);
    return;
  }

  if (namespace === 'courses' || namespace === 'thumbnails') {
    if (!SAFE_ID_RE.test(scopeId)) {
      throw new HttpError(400, 'Invalid course scope in object key.');
    }
    const access = await checkCourseAccess(scopeId, caller);
    if (access.courseExists && !access.canUpload) {
      throw new HttpError(403, 'Only the course creator can upload or modify files in this course. Admins can only delete.');
    }
    return;
  }

  if (await isCallerAdmin(caller)) return;
  throw new HttpError(403, 'You do not have permission to upload this asset.');
}

async function assertKeyDeleteAccess(
  key: string,
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string }
): Promise<void> {
  if (!isSafeTigrisObjectKey(key) && !isArchiveObjectKey(key)) {
    throw new HttpError(400, 'Invalid storage object key.');
  }
  const parts = key.split('/');
  const namespace = parts[0];
  const scopeId = parts[1] || '';

  if (namespace === 'skill-demos' || namespace === 'avatars') {
    if (caller.uid === scopeId) return;
    if (await isCallerAdmin(caller)) return;
    throw new HttpError(403, 'You can only delete your own files.');
  }

  if (namespace === 'swap-videos') {
    await checkSwapVideoAccess(scopeId, caller);
    return;
  }

  if (namespace === 'courses' || namespace === 'thumbnails') {
    if (!SAFE_ID_RE.test(scopeId)) {
      throw new HttpError(400, 'Invalid course scope in object key.');
    }
    const access = await checkCourseAccess(scopeId, caller);
    if (!access.canDelete) {
      throw new HttpError(403, 'Only the course creator or an admin can delete this file.');
    }
    return;
  }

  if (await isCallerAdmin(caller)) return;
  throw new HttpError(403, 'Only admins can delete shared assets.');
}

function formatError(req: Request, err: unknown): Response {
  if (err instanceof HttpError) {
    return jsonResponse(req, { ok: false, error: err.message }, err.status);
  }
  console.error('Video server API error:', err);
  return jsonResponse(
    req,
    { ok: false, error: err instanceof Error ? err.message : 'Unable to process server storage request.' },
    500
  );
}

export async function handleTigrisStatus(req: Request): Promise<Response> {
  try {
    const caller = await verifyCaller(req);
    const config = resolveTigrisConfig();
    const active = await readActiveVideoServerConfig(caller.idToken);
    if (config.configured) {
      await ensureB2BucketCors(config).catch(() => {});
    }
    const archiveConfigured = Boolean(active.cfWorkerBaseUrl);
    const archiveReady = archiveConfigured && Boolean(getArchiveProxySecret());
    const effectiveProvider = resolveEffectiveStorageProvider(active, config);
    return jsonResponse(req, {
      ok: true,
      provider: effectiveProvider,
      configuredProvider: active.provider,
      configured: effectiveProvider === 'archive' ? archiveReady : config.configured,
      b2Configured: config.configured,
      archiveConfigured,
      archiveReady,
      cfWorkerBaseUrl: active.cfWorkerBaseUrl,
      linkTtlSeconds: getArchiveLinkTtlSeconds(),
      bucket: effectiveProvider === 'archive' ? 'archive' : 'server',
      maxUploadMb: 5120,
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleTigrisPresignUpload(req: Request): Promise<Response> {
  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const caller = await verifyCaller(req);
    const active = await readActiveVideoServerConfig(caller.idToken);

    const body = (await req.json().catch(() => null)) as {
      purpose?: unknown;
      courseId?: unknown;
      conversationId?: unknown;
      certificateCode?: unknown;
      filename?: unknown;
      contentType?: unknown;
      size?: unknown;
    } | null;

    if (!body || typeof body !== 'object') {
      throw new HttpError(400, 'Invalid JSON request body.');
    }

    const rawPurpose = String(body.purpose || '').trim();
    const isAllStoragePurpose =
      rawPurpose === 'skill_demo' ||
      rawPurpose === 'course_file' ||
      rawPurpose === 'swap_video' ||
      rawPurpose === 'thumbnail' ||
      rawPurpose === 'avatar' ||
      rawPurpose === 'certificate';

    if (!isAllStoragePurpose) {
      throw new HttpError(400, 'Unsupported upload purpose.');
    }
    const purpose: TigrisUploadPurpose = rawPurpose;
    const rawCourseId = typeof body.courseId === 'string' ? body.courseId.trim() : '';
    const rawConversationId =
      typeof body.conversationId === 'string'
        ? body.conversationId.trim()
        : rawCourseId;
    const rawCertCode = typeof body.certificateCode === 'string' ? body.certificateCode.trim() : '';

    if (purpose === 'course_file' || purpose === 'thumbnail') {
      if (rawCourseId && !SAFE_ID_RE.test(rawCourseId)) {
        throw new HttpError(400, 'Invalid courseId format.');
      }
      if (purpose === 'course_file' && !rawCourseId) {
        throw new HttpError(400, 'A valid courseId is required for course file uploads.');
      }
      if (rawCourseId) {
        const access = await checkCourseAccess(rawCourseId, caller);
        if (access.courseExists && !access.canUpload) {
          throw new HttpError(403, 'Only the course creator can upload files to this course. Admins can only delete.');
        }
      }
    } else if (purpose === 'swap_video') {
      await checkSwapVideoAccess(rawConversationId, caller);
    }

    const fileSize = Number(body.size);
    const b2Config = resolveTigrisConfig();
    const requestedProvider = typeof (body as { provider?: unknown })?.provider === 'string'
      ? String((body as { provider?: unknown }).provider).trim().toLowerCase()
      : '';
    const effectiveProvider = requestedProvider === 'b2'
      ? 'b2'
      : resolveEffectiveStorageProvider(active, b2Config);

    if (effectiveProvider === 'archive') {
      if (!active.cfWorkerBaseUrl) {
        return jsonResponse(
          req,
          {
            ok: false,
            code: 'ARCHIVE_NOT_CONFIGURED',
            error: 'Cloudflare Worker URL is not set. Run /serverswitch archive https://your-worker.workers.dev',
          },
          503
        );
      }
      const proxySecret = getArchiveProxySecret();
      if (!proxySecret) {
        return jsonResponse(
          req,
          {
            ok: false,
            code: 'ARCHIVE_SECRET_MISSING',
            error: 'Add PROXY (or CF_ARCHIVE_PROXY_SECRET) matching your Cloudflare Worker secret to this server\'s environment secrets and restart/redeploy.',
          },
          503
        );
      }

      const { safeFilename, mimeType } = validateArchiveUploadFile(
        purpose,
        typeof body.filename === 'string' ? body.filename : '',
        fileSize,
        typeof body.contentType === 'string' ? body.contentType : undefined
      );

      const scopeId =
        purpose === 'swap_video'
          ? rawConversationId
          : purpose === 'certificate'
            ? rawCourseId || (SAFE_ID_RE.test(rawCertCode) ? rawCertCode : caller.uid)
            : rawCourseId || caller.uid;
      const key = buildArchiveObjectKey(purpose, caller.uid, scopeId, safeFilename);
      const { token, expiresIn } = createArchiveProxyToken(proxySecret, {
        m: 'p',
        k: key,
        fn: safeFilename,
        ct: mimeType,
        ttlSeconds: ARCHIVE_UPLOAD_EXPIRES_SECONDS,
      });
      const uploadUrl = buildArchiveProxyUrl(active.cfWorkerBaseUrl, 'p', token);
      const isPublicImage =
        purpose === 'thumbnail' || purpose === 'avatar' || purpose === 'certificate';
      const accessUrl = isPublicImage
        ? buildPublicImageAccessPath(key, safeFilename)
        : buildTigrisAccessPath(key, safeFilename);

      return jsonResponse(req, {
        ok: true,
        provider: 'archive',
        bucket: 'archive',
        key,
        filename: safeFilename,
        contentType: mimeType,
        size: fileSize,
        expiresIn,
        uploadUrl,
        accessUrl,
      });
    }

    // Backblaze B2 handles course files, videos, and images when active
    const { safeFilename, mimeType } = validateUploadFile(
      purpose,
      typeof body.filename === 'string' ? body.filename : '',
      fileSize,
      typeof body.contentType === 'string' ? body.contentType : undefined
    );

    const config = resolveTigrisConfig();
    if (!config.configured) {
      return jsonResponse(
        req,
        {
          ok: false,
          code: 'SERVER_MEDIA_NOT_CONFIGURED',
          error: 'Video server storage is not configured yet.',
        },
        503
      );
    }

    const scopeId =
      purpose === 'swap_video'
        ? rawConversationId
        : purpose === 'certificate'
          ? rawCourseId || (SAFE_ID_RE.test(rawCertCode) ? rawCertCode : caller.uid)
          : rawCourseId || caller.uid;
    const key = buildGeneratedObjectKey(purpose, caller.uid, scopeId, safeFilename);
    await ensureB2BucketCors(config).catch(() => {});
    const uploadUrl = createTigrisPresignedUrl({
      config,
      method: 'PUT',
      key,
      expiresInSeconds: UPLOAD_EXPIRES_SECONDS,
    });
    const isPublicImage =
      purpose === 'thumbnail' || purpose === 'avatar' || purpose === 'certificate';
    const accessUrl = isPublicImage
      ? buildPublicImageAccessPath(key, safeFilename)
      : buildTigrisAccessPath(key, safeFilename);

    return jsonResponse(req, {
      ok: true,
      provider: 'b2',
      bucket: 'server',
      key,
      filename: safeFilename,
      contentType: mimeType,
      size: fileSize,
      expiresIn: UPLOAD_EXPIRES_SECONDS,
      uploadUrl,
      accessUrl,
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleTigrisPublicImage(req: Request): Promise<Response> {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const url = new URL(req.url, 'http://localhost');
    const key = (url.searchParams.get('key') || '').trim();
    const rawFilename = (url.searchParams.get('filename') || key.split('/').pop() || 'image.png').trim();
    const safeFilename = sanitizeUploadFilename(rawFilename);

    if (!isPublicImageObjectKey(key)) {
      throw new HttpError(400, 'Invalid public image key.');
    }

    let signedUrl = '';
    if (isArchiveObjectKey(key)) {
      const active = await readActiveVideoServerConfig('');
      const proxySecret = getArchiveProxySecret();
      if (!active.cfWorkerBaseUrl || !proxySecret) {
        throw new HttpError(503, 'Internet Archive Cloudflare Worker proxy is not configured.');
      }

      const ttlSeconds = getArchiveLinkTtlSeconds();
      const { token } = createArchiveProxyToken(proxySecret, {
        m: 'g',
        k: key,
        fn: safeFilename,
        d: 'inline',
        ct: inferMimeType(safeFilename),
        ttlSeconds,
      });
      signedUrl = buildArchiveProxyUrl(active.cfWorkerBaseUrl, 'g', token);
    } else {
      const config = resolveTigrisConfig();
      if (!config.configured) {
        throw new HttpError(503, 'Storage server is not configured yet.');
      }
      signedUrl = await createAuthorizedVideoDownloadUrl({
        config,
        key,
        disposition: 'inline',
        safeFilename,
        expiresInSeconds: DOWNLOAD_EXPIRES_SECONDS,
      });
    }

    return new Response(null, {
      status: 302,
      headers: {
        Location: signedUrl,
        'Cache-Control': 'public, max-age=3600',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleTigrisServerTest(req: Request): Promise<Response> {
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const caller = await verifyCaller(req);
    if (!(await isCallerAdmin(caller))) {
      throw new HttpError(403, 'Only verified admins can run storage server diagnostics.');
    }
    const url = new URL(req.url, 'http://localhost');
    const rawTarget = (url.searchParams.get('target') || 'all').trim().toLowerCase();
    const target: 'all' | 'active' | 'b2' | 'archive' =
      rawTarget === 'b2' || rawTarget === 'backblaze'
        ? 'b2'
        : rawTarget === 'archive' || rawTarget === 'ia' || rawTarget === 'internetarchive'
          ? 'archive'
          : rawTarget === 'active'
            ? 'active'
            : 'all';

    const activeConfig = await readActiveVideoServerConfig(caller.idToken);
    const report = await runVideoServerDiagnostics({ target, activeConfig });
    return jsonResponse(req, report);
  } catch (err) {
    return formatError(req, err);
  }
}

interface CachedB2Session {
  cacheKey: string;
  accountId: string;
  apiUrl: string;
  authToken: string;
  bucketId: string;
  capabilities: string[];
  expiresAt: number;
}

let cachedB2Session: CachedB2Session | null = null;
const B2_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const B2_CORS_CHECK_TTL_MS = 6 * 60 * 60 * 1000;
let lastCorsCheckedKey = '';
let lastCorsCheckedAt = 0;

export function buildCdnDownloadUrl(params: {
  cdnBaseUrl: string;
  bucket: string;
  key: string;
  authorizationToken: string;
  disposition?: 'inline' | 'attachment';
  safeFilename?: string;
}): string {
  const cleanBase = params.cdnBaseUrl.trim().replace(/\/+$/, '');
  const encodedPath = encodeObjectKeyPath(params.key);
  const query = new URLSearchParams();
  query.set('Authorization', params.authorizationToken);
  if (params.disposition === 'attachment' && params.safeFilename) {
    query.set('b2ContentDisposition', `attachment; filename="${params.safeFilename}"`);
  }
  return `${cleanBase}/file/${encodeRfc3986(params.bucket)}/${encodedPath}?${query.toString()}`;
}

async function getB2NativeSession(config: TigrisConfig, forceRefresh = false): Promise<{
  accountId: string;
  apiUrl: string;
  authToken: string;
  bucketId: string;
  capabilities: string[];
}> {
  const cacheKey = `${config.accessKeyId}:${config.bucket}:${config.secretAccessKey.slice(-6)}`;
  if (!forceRefresh && cachedB2Session && cachedB2Session.cacheKey === cacheKey && Date.now() < cachedB2Session.expiresAt) {
    return {
      accountId: cachedB2Session.accountId,
      apiUrl: cachedB2Session.apiUrl,
      authToken: cachedB2Session.authToken,
      bucketId: cachedB2Session.bucketId,
      capabilities: cachedB2Session.capabilities,
    };
  }

  const basic = Buffer.from(`${config.accessKeyId}:${config.secretAccessKey}`, 'utf8').toString('base64');
  const authRes = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
    method: 'GET',
    headers: { Authorization: `Basic ${basic}` },
  });
  if (!authRes.ok) {
    throw new Error(`Storage authorization failed (${authRes.status}).`);
  }
  const authData = (await authRes.json()) as {
    accountId: string;
    apiUrl: string;
    authorizationToken: string;
    allowed?: {
      bucketId?: string | null;
      bucketName?: string | null;
      capabilities?: string[];
    };
  };

  let bucketId =
    authData.allowed?.bucketId &&
    (!authData.allowed.bucketName || authData.allowed.bucketName === config.bucket)
      ? authData.allowed.bucketId
      : '';

  if (!bucketId) {
    const listRes = await fetch(`${authData.apiUrl}/b2api/v2/b2_list_buckets`, {
      method: 'POST',
      headers: {
        Authorization: authData.authorizationToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        accountId: authData.accountId,
        bucketName: config.bucket,
      }),
    });
    if (!listRes.ok) {
      throw new Error(`Unable to resolve storage bucket (${listRes.status}).`);
    }
    const listData = (await listRes.json()) as {
      buckets?: Array<{ bucketId: string; bucketName: string }>;
    };
    const matched = (listData.buckets || []).find(
      (b) => (b.bucketName || '').toLowerCase() === config.bucket.toLowerCase()
    );
    bucketId = matched?.bucketId || '';
  }

  if (!bucketId) {
    throw new Error('Target storage bucket was not found for this key.');
  }

  const capabilities = Array.isArray(authData.allowed?.capabilities)
    ? authData.allowed.capabilities
    : [];

  cachedB2Session = {
    cacheKey,
    accountId: authData.accountId,
    apiUrl: authData.apiUrl,
    authToken: authData.authorizationToken,
    bucketId,
    capabilities,
    expiresAt: Date.now() + B2_SESSION_TTL_MS,
  };

  return {
    accountId: authData.accountId,
    apiUrl: authData.apiUrl,
    authToken: authData.authorizationToken,
    bucketId,
    capabilities,
  };
}

interface B2CorsRule {
  corsRuleName: string;
  allowedOrigins: string[];
  allowedHeaders?: string[];
  allowedOperations: string[];
  exposeHeaders?: string[];
  maxAgeSeconds: number;
}

async function ensureB2BucketCors(config: TigrisConfig): Promise<void> {
  if (!/backblazeb2\.com/i.test(config.endpoint)) return;
  const checkKey = `${config.accessKeyId}:${config.bucket}`;
  if (lastCorsCheckedKey === checkKey && Date.now() - lastCorsCheckedAt < B2_CORS_CHECK_TTL_MS) {
    return;
  }

  try {
    let session = await getB2NativeSession(config);
    if (!session.capabilities.includes('writeBuckets') || !session.capabilities.includes('listBuckets')) {
      lastCorsCheckedKey = checkKey;
      lastCorsCheckedAt = Date.now();
      return;
    }

    let listRes = await fetch(`${session.apiUrl}/b2api/v2/b2_list_buckets`, {
      method: 'POST',
      headers: {
        Authorization: session.authToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        accountId: session.accountId,
        bucketId: session.bucketId,
      }),
    });
    if (listRes.status === 401) {
      session = await getB2NativeSession(config, true);
      listRes = await fetch(`${session.apiUrl}/b2api/v2/b2_list_buckets`, {
        method: 'POST',
        headers: {
          Authorization: session.authToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          accountId: session.accountId,
          bucketId: session.bucketId,
        }),
      });
    }
    if (!listRes.ok) return;

    const listData = (await listRes.json()) as {
      buckets?: Array<{ bucketId: string; revision?: number; corsRules?: B2CorsRule[] }>;
    };
    const bucket = (listData.buckets || []).find((b) => b.bucketId === session.bucketId);
    if (!bucket) return;

    const existingRules = Array.isArray(bucket.corsRules) ? bucket.corsRules : [];
    const alreadySupportsS3Put = existingRules.some((rule) => {
      const origins = rule.allowedOrigins || [];
      const ops = rule.allowedOperations || [];
      const headers = (rule.allowedHeaders || []).map((h) => h.toLowerCase());
      const expose = (rule.exposeHeaders || []).map((h) => h.toLowerCase());
      return (
        origins.includes('*') &&
        ops.includes('s3_put') &&
        ops.includes('s3_get') &&
        (headers.includes('*') || headers.includes('content-type')) &&
        expose.includes('etag')
      );
    });
    if (alreadySupportsS3Put) {
      lastCorsCheckedKey = checkKey;
      lastCorsCheckedAt = Date.now();
      return;
    }

    const updatedRules: B2CorsRule[] = [
      {
        corsRuleName: 'skillswap-s3-video-cors',
        allowedOrigins: ['*'],
        allowedHeaders: ['*'],
        allowedOperations: [
          's3_get',
          's3_head',
          's3_put',
          's3_post',
          's3_delete',
          'b2_download_file_by_id',
          'b2_download_file_by_name',
          'b2_upload_file',
          'b2_upload_part',
        ],
        exposeHeaders: ['ETag', 'x-bz-content-sha1', 'x-bz-file-name'],
        maxAgeSeconds: 3600,
      },
    ];

    const updateRes = await fetch(`${session.apiUrl}/b2api/v2/b2_update_bucket`, {
      method: 'POST',
      headers: {
        Authorization: session.authToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        accountId: session.accountId,
        bucketId: session.bucketId,
        corsRules: updatedRules,
        ...(typeof bucket.revision === 'number' ? { ifRevisionIs: bucket.revision } : {}),
      }),
    });
    if (updateRes.ok) {
      lastCorsCheckedKey = checkKey;
      lastCorsCheckedAt = Date.now();
    }
  } catch {
    // Non-fatal: continue with upload flow even if bucket CORS sync hits a transient error
  }
}

async function createAuthorizedVideoDownloadUrl(params: {
  config: TigrisConfig;
  key: string;
  disposition: 'inline' | 'attachment';
  safeFilename: string;
  expiresInSeconds: number;
}): Promise<string> {
  const { config, key, disposition, safeFilename, expiresInSeconds } = params;

  if (config.cdnBaseUrl && /backblazeb2\.com/i.test(config.endpoint)) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const session = await getB2NativeSession(config, attempt > 0);
        const body: Record<string, unknown> = {
          bucketId: session.bucketId,
          fileNamePrefix: key,
          validDurationInSeconds: expiresInSeconds,
        };
        if (disposition === 'attachment') {
          body.b2ContentDisposition = `attachment; filename="${safeFilename}"`;
        }
        const dlAuthRes = await fetch(`${session.apiUrl}/b2api/v2/b2_get_download_authorization`, {
          method: 'POST',
          headers: {
            Authorization: session.authToken,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        if (dlAuthRes.status === 401 && attempt === 0) {
          cachedB2Session = null;
          continue;
        }
        if (dlAuthRes.ok) {
          const dlAuthData = (await dlAuthRes.json()) as { authorizationToken?: string };
          if (dlAuthData?.authorizationToken) {
            return buildCdnDownloadUrl({
              cdnBaseUrl: config.cdnBaseUrl,
              bucket: config.bucket,
              key,
              authorizationToken: dlAuthData.authorizationToken,
              disposition,
              safeFilename,
            });
          }
        }
        break;
      } catch {
        if (attempt === 0) cachedB2Session = null;
      }
    }
  }

  return createTigrisPresignedUrl({
    config,
    method: 'GET',
    key,
    expiresInSeconds,
    extraQuery: {
      'response-content-disposition': `${disposition}; filename="${safeFilename}"`,
    },
  });
}

export async function handleTigrisPresignDownload(req: Request): Promise<Response> {
  try {
    const caller = await verifyCaller(req);
    const url = new URL(req.url, 'http://localhost');
    const key = (url.searchParams.get('key') || '').trim();
    const disposition = 'inline' as const;
    const rawFilename = (url.searchParams.get('filename') || key.split('/').pop() || 'file').trim();
    const safeFilename = sanitizeUploadFilename(rawFilename);

    await assertKeyReadAccess(key, caller);

    if (isArchiveObjectKey(key)) {
      const active = await readActiveVideoServerConfig(caller.idToken);
      const proxySecret = getArchiveProxySecret();
      if (!active.cfWorkerBaseUrl || !proxySecret) {
        return jsonResponse(
          req,
          {
            ok: false,
            code: 'ARCHIVE_NOT_CONFIGURED',
            error:
              'Internet Archive Cloudflare Worker proxy is not configured. Add PROXY (or CF_ARCHIVE_PROXY_SECRET) matching your Cloudflare Worker secret and restart/redeploy.',
          },
          503
        );
      }
      const ttlSeconds = getArchiveLinkTtlSeconds();
      const { token, expiresIn } = createArchiveProxyToken(proxySecret, {
        m: 'g',
        k: key,
        fn: safeFilename,
        d: disposition,
        ct: inferMimeType(safeFilename),
        ttlSeconds,
      });
      return jsonResponse(req, {
        ok: true,
        provider: 'archive',
        bucket: 'archive',
        key,
        filename: safeFilename,
        expiresIn,
        downloadUrl: buildArchiveProxyUrl(active.cfWorkerBaseUrl, 'g', token),
      });
    }

    const config = resolveTigrisConfig();
    if (!config.configured) {
      return jsonResponse(
        req,
        {
          ok: false,
          code: 'SERVER_MEDIA_NOT_CONFIGURED',
          error: 'Video server storage is not configured yet.',
        },
        503
      );
    }

    const downloadUrl = await createAuthorizedVideoDownloadUrl({
      config,
      key,
      disposition,
      safeFilename,
      expiresInSeconds: DOWNLOAD_EXPIRES_SECONDS,
    });

    return jsonResponse(req, {
      ok: true,
      provider: 'b2',
      bucket: 'server',
      key,
      filename: safeFilename,
      expiresIn: DOWNLOAD_EXPIRES_SECONDS,
      downloadUrl,
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleTigrisDelete(req: Request): Promise<Response> {
  try {
    if (req.method !== 'DELETE' && req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const caller = await verifyCaller(req);
    const url = new URL(req.url, 'http://localhost');
    let key = (url.searchParams.get('key') || '').trim();
    if (!key) {
      const body = (await req.json().catch(() => null)) as { key?: unknown } | null;
      key = typeof body?.key === 'string' ? body.key.trim() : '';
    }

    await assertKeyDeleteAccess(key, caller);

    if (isArchiveObjectKey(key)) {
      const active = await readActiveVideoServerConfig(caller.idToken);
      const proxySecret = getArchiveProxySecret();
      if (!active.cfWorkerBaseUrl || !proxySecret) {
        return jsonResponse(req, {
          ok: true,
          deleted: false,
          provider: 'archive',
          key,
          note: 'CF Worker proxy is not configured; record unlinked only.',
        });
      }
      const { token } = createArchiveProxyToken(proxySecret, {
        m: 'x',
        k: key,
        ttlSeconds: 300,
      });
      const delUrl = buildArchiveProxyUrl(active.cfWorkerBaseUrl, 'x', token);
      const delRes = await fetchWithTimeout(delUrl, { method: 'DELETE' }, 10000);
      if (!delRes.ok && delRes.status !== 404) {
        throw new HttpError(502, `Archive delete failed (HTTP ${delRes.status}).`);
      }
      return jsonResponse(req, { ok: true, deleted: true, provider: 'archive', key });
    }

    const config = resolveTigrisConfig();
    if (!config.configured) {
      return jsonResponse(
        req,
        {
          ok: false,
          code: 'SERVER_MEDIA_NOT_CONFIGURED',
          error: 'Video server storage is not configured yet.',
        },
        503
      );
    }

    const signedDeleteUrl = createTigrisPresignedUrl({
      config,
      method: 'DELETE',
      key,
      expiresInSeconds: 120,
    });

    const delRes = await fetch(signedDeleteUrl, { method: 'DELETE' });
    if (!delRes.ok && delRes.status !== 404) {
      throw new HttpError(502, `Server delete failed (HTTP ${delRes.status}).`);
    }

    return jsonResponse(req, { ok: true, deleted: true, provider: 'b2', key });
  } catch (err) {
    return formatError(req, err);
  }
}

const DEFAULT_MULTIPART_PART_BYTES = 8 * 1024 * 1024; // 8 MB parts
const MIN_MULTIPART_PART_BYTES = 5 * 1024 * 1024; // S3 minimum (except last part)
const MAX_MULTIPART_PARTS = 10_000;
const INITIAL_PRESIGNED_PARTS_BATCH = 64; // covers up to 512 MB in a single init round-trip
const MAX_SIGN_PARTS_BATCH = 128;

export function computeMultipartPartSize(fileSize: number): {
  partSize: number;
  partCount: number;
} {
  const safeSize = Math.max(1, Math.floor(fileSize));
  const minForCount = Math.ceil(safeSize / MAX_MULTIPART_PARTS);
  const partSize = Math.max(
    DEFAULT_MULTIPART_PART_BYTES,
    MIN_MULTIPART_PART_BYTES,
    Math.ceil(minForCount / (1024 * 1024)) * 1024 * 1024
  );
  const partCount = Math.max(1, Math.ceil(safeSize / partSize));
  return { partSize, partCount };
}

export function isSafeUploadId(uploadId: string): boolean {
  const trimmed = (uploadId || '').trim();
  if (!trimmed || trimmed.length > 512) return false;
  return !/[\r\n\s<>'"]/.test(trimmed);
}

export function parseMultipartUploadId(xml: string): string | null {
  const match = (xml || '').match(/<UploadId>([^<]+)<\/UploadId>/i);
  const id = match?.[1]?.trim() || '';
  return isSafeUploadId(id) ? id : null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface MultipartCompletedPart {
  partNumber: number;
  etag: string;
}

export function buildCompleteMultipartXml(parts: MultipartCompletedPart[]): string {
  const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  const items = sorted.map((part) => {
    const cleanEtag = part.etag.trim().replace(/^"+|"+$/g, '');
    return `<Part><PartNumber>${Math.floor(part.partNumber)}</PartNumber><ETag>&quot;${escapeXml(cleanEtag)}&quot;</ETag></Part>`;
  });
  return `<CompleteMultipartUpload>${items.join('')}</CompleteMultipartUpload>`;
}

/**
 * Performs an AWS SigV4 header-signed request directly from the server to Tigris
 * (used for multipart init, complete, and abort control calls with exact payload hash).
 */
async function signedTigrisFetch(params: {
  config: TigrisConfig;
  method: 'POST' | 'DELETE';
  key: string;
  query: Record<string, string>;
  body?: string;
  contentType?: string;
}): Promise<Response> {
  const { config, method, key, query, body = '', contentType } = params;
  const { host, origin } = buildTigrisVirtualHost(config.bucket, config.endpoint);
  const { amzDate, dateStamp } = toAmzDate(new Date());
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalUri = `/${encodeObjectKeyPath(key)}`;
  const payloadHash = sha256Hex(body);

  const canonicalQueryString = Object.entries(query)
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
    )
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const headerEntries: Array<[string, string]> = [
    ['host', host],
    ['x-amz-content-sha256', payloadHash],
    ['x-amz-date', amzDate],
  ];
  if (contentType) {
    headerEntries.push(['content-type', contentType.trim()]);
  }
  headerEntries.sort(([a], [b]) => a.localeCompare(b));

  const canonicalHeaders = headerEntries.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = headerEntries.map(([k]) => k).join(';');
  const canonicalRequest = [
    method,
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getSigningKey(config.secretAccessKey, dateStamp, config.region);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) {
    headers['Content-Type'] = contentType.trim();
  }

  const url = `${origin}${canonicalUri}${canonicalQueryString ? `?${canonicalQueryString}` : ''}`;
  try {
    return await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? body : undefined,
    });
  } catch (err) {
    throw new HttpError(
      502,
      `Video server connection failed: ${err instanceof Error ? err.message : 'upstream unreachable'}.`
    );
  }
}

function signMultipartPartUrls(
  config: TigrisConfig,
  key: string,
  uploadId: string,
  partNumbers: number[]
): Array<{ partNumber: number; uploadUrl: string }> {
  const now = new Date();
  return partNumbers.map((partNumber) => ({
    partNumber,
    uploadUrl: createTigrisPresignedUrl({
      config,
      method: 'PUT',
      key,
      expiresInSeconds: UPLOAD_EXPIRES_SECONDS,
      extraQuery: {
        partNumber: String(partNumber),
        uploadId,
      },
      now,
    }),
  }));
}

export async function handleTigrisMultipart(req: Request): Promise<Response> {
  try {
    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const caller = await verifyCaller(req);
    const config = resolveTigrisConfig();
    if (!config.configured) {
      return jsonResponse(
        req,
        {
          ok: false,
          code: 'SERVER_MEDIA_NOT_CONFIGURED',
          error: 'Video server storage is not configured yet.',
        },
        503
      );
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      throw new HttpError(400, 'Invalid JSON request body.');
    }

    const action = String(body.action || '').trim().toLowerCase();

    if (action === 'init') {
      const rawPurpose = String(body.purpose || '').trim();
      if (rawPurpose !== 'skill_demo' && rawPurpose !== 'course_file' && rawPurpose !== 'swap_video') {
        throw new HttpError(400, 'Only video uploads are routed to the video server.');
      }
      const purpose: TigrisUploadPurpose = rawPurpose;
      const rawCourseId = typeof body.courseId === 'string' ? body.courseId.trim() : '';
      const rawConversationId =
        typeof body.conversationId === 'string'
          ? body.conversationId.trim()
          : rawCourseId;

      if (purpose === 'course_file') {
        if (!rawCourseId || !SAFE_ID_RE.test(rawCourseId)) {
          throw new HttpError(400, 'A valid courseId is required for course video uploads.');
        }
        const access = await checkCourseAccess(rawCourseId, caller);
        if (access.courseExists && !access.canUpload) {
          throw new HttpError(403, 'Only the course creator can upload videos to this course. Admins can only delete.');
        }
      } else if (purpose === 'swap_video') {
        await checkSwapVideoAccess(rawConversationId, caller);
      }

      const size = Number(body.size);
      const { safeFilename, mimeType } = validateUploadFile(
        purpose,
        typeof body.filename === 'string' ? body.filename : '',
        size,
        typeof body.contentType === 'string' ? body.contentType : undefined
      );

      const scopeId = purpose === 'swap_video' ? rawConversationId : rawCourseId;
      const key = buildGeneratedObjectKey(purpose, caller.uid, scopeId, safeFilename);
      await ensureB2BucketCors(config).catch(() => {});
      const initRes = await signedTigrisFetch({
        config,
        method: 'POST',
        key,
        query: { uploads: '' },
        body: '',
        contentType: mimeType,
      });
      if (!initRes.ok) {
        const errBody = await initRes.text().catch(() => '');
        const errCode = errBody.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
        throw new HttpError(
          502,
          errCode
            ? `Unable to start video upload on server (HTTP ${initRes.status}: ${errCode}).`
            : `Unable to start video upload on server (HTTP ${initRes.status}).`
        );
      }
      const xml = await initRes.text();
      const uploadId = parseMultipartUploadId(xml);
      if (!uploadId) {
        throw new HttpError(502, 'Video server did not return a valid upload session.');
      }

      const { partSize, partCount } = computeMultipartPartSize(size);
      const initialCount = Math.min(partCount, INITIAL_PRESIGNED_PARTS_BATCH);
      const partNumbers = Array.from({ length: initialCount }, (_, idx) => idx + 1);
      const partUrls = signMultipartPartUrls(config, key, uploadId, partNumbers);
      const singlePutUrl = createTigrisPresignedUrl({
        config,
        method: 'PUT',
        key,
        expiresInSeconds: UPLOAD_EXPIRES_SECONDS,
      });

      return jsonResponse(req, {
        ok: true,
        bucket: 'server',
        key,
        uploadId,
        partSize,
        partCount,
        filename: safeFilename,
        contentType: mimeType,
        size,
        expiresIn: UPLOAD_EXPIRES_SECONDS,
        partUrls,
        singlePutUrl,
        accessUrl: buildTigrisAccessPath(key, safeFilename),
      });
    }

    if (action === 'sign-parts') {
      const key = String(body.key || '').trim();
      const uploadId = String(body.uploadId || '').trim();
      if (!isSafeUploadId(uploadId)) {
        throw new HttpError(400, 'Invalid upload session.');
      }
      await assertKeyUploadAccess(key, caller);

      const rawNumbers = Array.isArray(body.partNumbers) ? body.partNumbers : [];
      const partNumbers = rawNumbers
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 1 && n <= MAX_MULTIPART_PARTS)
        .slice(0, MAX_SIGN_PARTS_BATCH);

      if (partNumbers.length === 0) {
        throw new HttpError(400, 'Provide at least one valid part number.');
      }
      const uniqueNumbers = Array.from(new Set(partNumbers));
      const partUrls = signMultipartPartUrls(config, key, uploadId, uniqueNumbers);
      return jsonResponse(req, { ok: true, key, uploadId, partUrls });
    }

    if (action === 'complete') {
      const key = String(body.key || '').trim();
      const uploadId = String(body.uploadId || '').trim();
      if (!isSafeUploadId(uploadId)) {
        throw new HttpError(400, 'Invalid upload session.');
      }
      await assertKeyUploadAccess(key, caller);

      const rawParts = Array.isArray(body.parts) ? body.parts : [];
      const parts: MultipartCompletedPart[] = [];
      const seen = new Set<number>();
      for (const entry of rawParts) {
        if (!entry || typeof entry !== 'object') continue;
        const partNumber = Math.floor(Number((entry as { partNumber?: unknown }).partNumber));
        const etag = String((entry as { etag?: unknown }).etag || '').trim();
        if (!Number.isFinite(partNumber) || partNumber < 1 || partNumber > MAX_MULTIPART_PARTS) continue;
        if (!etag || etag.length > 256 || seen.has(partNumber)) continue;
        seen.add(partNumber);
        parts.push({ partNumber, etag });
      }
      if (parts.length === 0) {
        throw new HttpError(400, 'No completed upload parts were provided.');
      }

      const xmlBody = buildCompleteMultipartXml(parts);
      const completeRes = await signedTigrisFetch({
        config,
        method: 'POST',
        key,
        query: { uploadId },
        body: xmlBody,
        contentType: 'application/xml',
      });
      if (!completeRes.ok) {
        const errBody = await completeRes.text().catch(() => '');
        const errCode = errBody.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
        throw new HttpError(
          502,
          errCode
            ? `Unable to finalize video upload on server (HTTP ${completeRes.status}: ${errCode}).`
            : `Unable to finalize video upload on server (HTTP ${completeRes.status}).`
        );
      }

      const safeFilename = sanitizeUploadFilename(key.split('/').pop() || 'video.mp4');
      return jsonResponse(req, {
        ok: true,
        bucket: 'server',
        key,
        filename: safeFilename,
        accessUrl: buildTigrisAccessPath(key, safeFilename),
      });
    }

    if (action === 'abort') {
      const key = String(body.key || '').trim();
      const uploadId = String(body.uploadId || '').trim();
      if (!isSafeUploadId(uploadId)) {
        throw new HttpError(400, 'Invalid upload session.');
      }
      await assertKeyUploadAccess(key, caller);

      await signedTigrisFetch({
        config,
        method: 'DELETE',
        key,
        query: { uploadId },
      }).catch(() => null);

      return jsonResponse(req, { ok: true, aborted: true, key });
    }

    throw new HttpError(400, 'Unknown multipart upload action.');
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleTigrisProxyUpload(req: Request): Promise<Response> {
  try {
    if (req.method !== 'POST' && req.method !== 'PUT') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const caller = await verifyCaller(req);
    const config = resolveTigrisConfig();
    if (!config.configured) {
      return jsonResponse(
        req,
        {
          ok: false,
          code: 'SERVER_MEDIA_NOT_CONFIGURED',
          error: 'Video server storage is not configured yet.',
        },
        503
      );
    }

    const url = new URL(req.url, 'http://localhost');
    const key = (url.searchParams.get('key') || '').trim();
    const uploadId = (url.searchParams.get('uploadId') || '').trim();
    const partNumberRaw = (url.searchParams.get('partNumber') || '').trim();

    await assertKeyUploadAccess(key, caller);

    let extraQuery: Record<string, string> | undefined;
    if (uploadId || partNumberRaw) {
      if (!isSafeUploadId(uploadId)) {
        throw new HttpError(400, 'Invalid upload session.');
      }
      const partNumber = Math.floor(Number(partNumberRaw));
      if (!Number.isFinite(partNumber) || partNumber < 1 || partNumber > MAX_MULTIPART_PARTS) {
        throw new HttpError(400, 'Invalid multipart part number.');
      }
      extraQuery = {
        partNumber: String(partNumber),
        uploadId,
      };
    }

    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.byteLength === 0) {
      throw new HttpError(400, 'Video upload payload is empty.');
    }

    const safeFilename = sanitizeUploadFilename(key.split('/').pop() || 'video.mp4');
    const mimeType = inferMimeType(
      safeFilename,
      req.headers.get('content-type') || undefined
    );

    const signedPutUrl = createTigrisPresignedUrl({
      config,
      method: 'PUT',
      key,
      expiresInSeconds: UPLOAD_EXPIRES_SECONDS,
      extraQuery,
    });

    let putRes: Response;
    try {
      putRes = await fetch(signedPutUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: Buffer.from(bytes),
      });
    } catch (err) {
      throw new HttpError(
        502,
        `Video server connection failed: ${err instanceof Error ? err.message : 'upstream unreachable'}.`
      );
    }

    if (!putRes.ok) {
      const errBody = await putRes.text().catch(() => '');
      const errCode = errBody.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
      throw new HttpError(
        502,
        errCode
          ? `Server storage rejected upload (HTTP ${putRes.status}: ${errCode}).`
          : `Server storage rejected upload (HTTP ${putRes.status}).`
      );
    }

    const etag = (putRes.headers.get('etag') || putRes.headers.get('ETag') || '').trim();
    return jsonResponse(req, {
      ok: true,
      key,
      filename: safeFilename,
      etag,
      accessUrl: buildTigrisAccessPath(key, safeFilename),
    });
  } catch (err) {
    return formatError(req, err);
  }
}

// -----------------------------------------------------------------------------
// Course Files Listing, Status, Download, and Delete (B2 + Internet Archive)
// -----------------------------------------------------------------------------
function inferCourseFileKindServer(
  filename: string
): 'zip' | 'pdf' | 'video' | 'audio' | 'document' | 'image' {
  const lower = (filename || '').toLowerCase();
  if (/\.(zip|tgz|gz)$/.test(lower)) return 'zip';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.(mp4|webm|mov|m4v|mkv|ogv)$/.test(lower)) return 'video';
  if (/\.(mp3|wav|m4a|ogg|aac|flac)$/.test(lower)) return 'audio';
  if (/\.(png|jpe?g|webp|gif|avif)$/.test(lower)) return 'image';
  return 'document';
}

function unescapeXml(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stableNumericId(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) || 1;
}

function extractKeyAndFilenameFromUrl(rawUrl: string): { key: string; filename?: string } | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (!parsed.pathname.endsWith('/api/tigris/presign-download')) return null;
    const key = (parsed.searchParams.get('key') || '').trim();
    if (!key) return null;
    const filename = (parsed.searchParams.get('filename') || '').trim() || undefined;
    return { key, filename };
  } catch {
    return null;
  }
}

function stripStoragePrefixFromKey(key: string): string {
  const base = key.split('/').pop() || 'course_file';
  return base.replace(/^(?:ia_)?\d{10,}_[a-f0-9]{6,12}_/i, '') || base;
}

async function listB2ObjectsByPrefix(
  config: TigrisConfig,
  prefix: string
): Promise<Array<{ key: string; size: number; updatedAt: string }>> {
  if (!config.configured) return [];
  const { host, origin } = buildTigrisVirtualHost(config.bucket, config.endpoint);
  const { amzDate, dateStamp } = toAmzDate(new Date());
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalUri = '/';
  const payloadHash = sha256Hex('');

  const queryEntries: Array<[string, string]> = [
    ['list-type', '2'],
    ['max-keys', '200'],
    ['prefix', prefix],
  ];
  const canonicalQueryString = queryEntries
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey)
    )
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  const canonicalHeaders = [
    `host:${host}`,
    `x-amz-content-sha256:${payloadHash}`,
    `x-amz-date:${amzDate}`,
  ].join('\n') + '\n';
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getSigningKey(config.secretAccessKey, dateStamp, config.region);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const res = await fetchWithTimeout(
      `${origin}/?${canonicalQueryString}`,
      {
        method: 'GET',
        headers: {
          Authorization: authorization,
          'x-amz-content-sha256': payloadHash,
          'x-amz-date': amzDate,
        },
      },
      8000
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const out: Array<{ key: string; size: number; updatedAt: string }> = [];
    const blockRe = /<Contents>([\s\S]*?)<\/Contents>/gi;
    let m: RegExpExecArray | null;
    while ((m = blockRe.exec(xml)) !== null) {
      const block = m[1];
      const keyMatch = block.match(/<Key>([^<]+)<\/Key>/i);
      const sizeMatch = block.match(/<Size>(\d+)<\/Size>/i);
      const modMatch = block.match(/<LastModified>([^<]+)<\/LastModified>/i);
      const rawKey = keyMatch ? unescapeXml(keyMatch[1]).trim() : '';
      if (!rawKey) continue;
      out.push({
        key: rawKey,
        size: sizeMatch ? Number(sizeMatch[1]) || 0 : 0,
        updatedAt: modMatch ? modMatch[1].trim() : new Date().toISOString(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function getCourseStorageAvailability(idToken: string): Promise<{
  configured: boolean;
  provider: VideoServerProvider;
  b2Configured: boolean;
  archiveReady: boolean;
}> {
  const b2Config = resolveTigrisConfig();
  const active = await readActiveVideoServerConfig(idToken);
  const archiveReady = Boolean(active.cfWorkerBaseUrl && getArchiveProxySecret());
  const effectiveProvider = resolveEffectiveStorageProvider(active, b2Config);
  const configured = archiveReady || b2Config.configured;
  return {
    configured,
    provider: effectiveProvider,
    b2Configured: b2Config.configured,
    archiveReady,
  };
}

function toIsoTimestampServer(value: unknown): string {
  if (typeof value === 'string' && value.trim()) return value;
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

async function listMergedCourseFiles(
  courseId: string,
  callerIdToken: string,
  includeAccessUrls: boolean
): Promise<CoursePrivateFileSummary[]> {
  const byKey = new Map<string, CoursePrivateFileSummary>();

  const [privateFileDocs, b2Objects, courseDoc] = await Promise.all([
    listFirestoreCollection(`courses/${courseId}/privateFiles`, callerIdToken, 100).catch(() => []),
    listB2ObjectsByPrefix(resolveTigrisConfig(), `courses/${courseId}/`).catch(() => []),
    readFirestoreDoc(`courses/${courseId}`, callerIdToken).catch(() => null),
  ]);

  for (const docRow of privateFileDocs) {
    const key = typeof docRow.storageKey === 'string' ? docRow.storageKey.trim() : '';
    const displayName =
      (typeof docRow.displayName === 'string' && docRow.displayName.trim()) ||
      (key ? stripStoragePrefixFromKey(key) : 'course_file');
    const url =
      typeof docRow.url === 'string' && docRow.url.trim()
        ? docRow.url.trim()
        : key
        ? buildTigrisAccessPath(key, displayName)
        : '';
    const dedupKey = key || url || String(docRow._id || displayName);
    const kind = inferCourseFileKindServer(displayName);
    byKey.set(dedupKey, {
      id: stableNumericId(String(docRow._id || dedupKey)),
      name: key || String(docRow._id || displayName),
      displayName,
      size: typeof docRow.size === 'number' ? Math.max(0, Math.round(docRow.size)) : 0,
      contentType:
        typeof docRow.contentType === 'string' && docRow.contentType
          ? docRow.contentType
          : inferMimeType(displayName),
      kind,
      createdAt: toIsoTimestampServer(docRow.createdAt),
      updatedAt: toIsoTimestampServer(docRow.updatedAt),
      releaseTag: typeof docRow.releaseTag === 'string' ? docRow.releaseTag : 'server',
      url: includeAccessUrls ? url : '',
    });
  }

  for (const obj of b2Objects) {
    if (byKey.has(obj.key)) {
      const existing = byKey.get(obj.key)!;
      if (existing.size <= 0 && obj.size > 0) {
        existing.size = obj.size;
      }
      continue;
    }
    const displayName = stripStoragePrefixFromKey(obj.key);
    byKey.set(obj.key, {
      id: stableNumericId(obj.key),
      name: obj.key,
      displayName,
      size: obj.size,
      contentType: inferMimeType(displayName),
      kind: inferCourseFileKindServer(displayName),
      createdAt: obj.updatedAt,
      updatedAt: obj.updatedAt,
      releaseTag: 'server',
      url: includeAccessUrls ? buildTigrisAccessPath(obj.key, displayName) : '',
    });
  }

  const assetUrl = typeof courseDoc?.assetUrl === 'string' ? courseDoc.assetUrl.trim() : '';
  const assetFilename =
    typeof courseDoc?.assetFilename === 'string' ? courseDoc.assetFilename.trim() : '';
  if (assetUrl) {
    const ref = extractKeyAndFilenameFromUrl(assetUrl);
    const dedupKey = ref?.key || assetUrl;
    if (!byKey.has(dedupKey)) {
      const displayName =
        assetFilename || ref?.filename || (ref?.key ? stripStoragePrefixFromKey(ref.key) : 'course_material');
      byKey.set(dedupKey, {
        id: stableNumericId(dedupKey),
        name: ref?.key || dedupKey,
        displayName,
        size: 0,
        contentType: inferMimeType(displayName),
        kind: inferCourseFileKindServer(displayName),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        releaseTag: ref?.key && isArchiveObjectKey(ref.key) ? 'archive' : 'server',
        url: includeAccessUrls ? assetUrl : '',
      });
    }
  }

  return Array.from(byKey.values());
}

export async function handleCourseFilesStatusFromStorage(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const avail = await getCourseStorageAvailability(caller.idToken);
    return jsonResponse(req, {
      ok: true,
      configured: avail.configured,
      tokenConfigured: avail.configured,
      privateRepoConfigured: avail.configured,
      ready: avail.configured,
      provider: avail.provider,
      b2Configured: avail.b2Configured,
      archiveReady: avail.archiveReady,
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleCourseFilesListFromStorage(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const url = new URL(req.url, 'http://localhost');
    const courseId = (url.searchParams.get('courseId') || '').trim();
    if (!SAFE_ID_RE.test(courseId)) {
      return jsonResponse(req, { error: 'Invalid course ID.' }, 400);
    }

    const [access, avail] = await Promise.all([
      checkCourseAccess(courseId, caller),
      getCourseStorageAvailability(caller.idToken),
    ]);

    const files = await listMergedCourseFiles(courseId, caller.idToken, access.canDownload);
    return jsonResponse(req, {
      ok: true,
      configured: avail.configured,
      provider: avail.provider,
      courseId,
      courseExists: access.courseExists,
      canUpload: access.canUpload,
      canDelete: access.canDelete,
      canManage: access.canUpload,
      canDownload: access.canDownload,
      hasPurchased: access.hasPurchased,
      locked: !access.canDownload,
      fileCount: files.length,
      files,
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleCourseFilesDownloadFromStorage(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const url = new URL(req.url, 'http://localhost');
    const courseId = (url.searchParams.get('courseId') || '').trim();
    const assetId = (url.searchParams.get('assetId') || '').trim();
    let key = (url.searchParams.get('key') || '').trim();
    const mode = (url.searchParams.get('mode') || 'signed').trim().toLowerCase();
    const disposition: 'attachment' | 'inline' = 'inline';

    if (!SAFE_ID_RE.test(courseId)) {
      throw new HttpError(400, 'Invalid course ID.');
    }

    const access = await checkCourseAccess(courseId, caller);
    if (!access.canDownload) {
      throw new HttpError(403, 'Purchase or enroll in this course to access this private file.');
    }

    let resolvedFilename = '';
    let resolvedContentType = 'application/octet-stream';
    let resolvedSize = 0;

    if (!key) {
      const files = await listMergedCourseFiles(courseId, caller.idToken, true);
      const matched = files.find((f) => String(f.id) === assetId || f.name === assetId);
      if (!matched) {
        throw new HttpError(404, 'Course file not found.');
      }
      key = matched.name;
      resolvedFilename = matched.displayName;
      resolvedContentType = matched.contentType || inferMimeType(matched.displayName);
      resolvedSize = matched.size || 0;
    }

    await assertKeyReadAccess(key, caller);
    const safeFilename = sanitizeUploadFilename(
      resolvedFilename || key.split('/').pop() || 'course_file'
    );

    let signedUrl = '';
    if (isArchiveObjectKey(key)) {
      const active = await readActiveVideoServerConfig(caller.idToken);
      const proxySecret = getArchiveProxySecret();
      if (!active.cfWorkerBaseUrl || !proxySecret) {
        throw new HttpError(503, 'Internet Archive storage proxy is not configured yet.');
      }
      const { token } = createArchiveProxyToken(proxySecret, {
        m: 'g',
        k: key,
        fn: safeFilename,
        d: disposition,
        ct: inferMimeType(safeFilename),
        ttlSeconds: getArchiveLinkTtlSeconds(),
      });
      signedUrl = buildArchiveProxyUrl(active.cfWorkerBaseUrl, 'g', token);
    } else {
      const config = resolveTigrisConfig();
      if (!config.configured) {
        throw new HttpError(503, 'Video server storage is not configured yet.');
      }
      signedUrl = await createAuthorizedVideoDownloadUrl({
        config,
        key,
        disposition,
        safeFilename,
        expiresInSeconds: DOWNLOAD_EXPIRES_SECONDS,
      });
    }

    if (mode === 'stream') {
      const upstream = await fetchWithTimeout(signedUrl, { method: 'GET' }, 30000);
      if (!upstream.ok) {
        throw new HttpError(upstream.status, `Unable to stream file (HTTP ${upstream.status}).`);
      }
      const headers = new Headers();
      headers.set('Content-Type', upstream.headers.get('Content-Type') || resolvedContentType);
      headers.set('Content-Disposition', `${disposition}; filename="${safeFilename}"`);
      headers.set('Cache-Control', 'no-store');
      const arr = await upstream.arrayBuffer();
      return new Response(arr, { status: 200, headers });
    }

    return jsonResponse(req, {
      ok: true,
      downloadUrl: signedUrl,
      filename: safeFilename,
      contentType: resolvedContentType,
      size: resolvedSize,
    });
  } catch (err) {
    return formatError(req, err);
  }
}

export async function handleCourseFilesDeleteFromStorage(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    if (req.method !== 'DELETE' && req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }
    const caller = await verifyCaller(req);
    const url = new URL(req.url, 'http://localhost');
    const courseId = (url.searchParams.get('courseId') || '').trim();
    const assetId = (url.searchParams.get('assetId') || '').trim();
    let key = (url.searchParams.get('key') || '').trim();

    if (!key && SAFE_ID_RE.test(courseId) && assetId) {
      const files = await listMergedCourseFiles(courseId, caller.idToken, true);
      const matched = files.find((f) => String(f.id) === assetId || f.name === assetId);
      if (matched) {
        key = matched.name;
      }
    }

    if (!key) {
      return jsonResponse(req, { ok: true, deleted: false });
    }

    await assertKeyDeleteAccess(key, caller);

    if (isArchiveObjectKey(key)) {
      const active = await readActiveVideoServerConfig(caller.idToken);
      const proxySecret = getArchiveProxySecret();
      if (!active.cfWorkerBaseUrl || !proxySecret) {
        return jsonResponse(req, { ok: true, deleted: false, key });
      }
      const { token } = createArchiveProxyToken(proxySecret, {
        m: 'x',
        k: key,
        ttlSeconds: 300,
      });
      const delUrl = buildArchiveProxyUrl(active.cfWorkerBaseUrl, 'x', token);
      const delRes = await fetchWithTimeout(delUrl, { method: 'DELETE' }, 10000);
      if (!delRes.ok && delRes.status !== 404) {
        throw new HttpError(502, `Archive delete failed (HTTP ${delRes.status}).`);
      }
      return jsonResponse(req, { ok: true, deleted: true, provider: 'archive', key });
    }

    const config = resolveTigrisConfig();
    if (!config.configured) {
      throw new HttpError(503, 'Video server storage is not configured yet.');
    }
    const signedDeleteUrl = createTigrisPresignedUrl({
      config,
      method: 'DELETE',
      key,
      expiresInSeconds: 120,
    });
    const delRes = await fetch(signedDeleteUrl, { method: 'DELETE' });
    if (!delRes.ok && delRes.status !== 404) {
      throw new HttpError(502, `Server delete failed (HTTP ${delRes.status}).`);
    }
    return jsonResponse(req, { ok: true, deleted: true, provider: 'b2', key });
  } catch (err) {
    return formatError(req, err);
  }
}
