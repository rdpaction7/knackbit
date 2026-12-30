import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const OWNER_EMAIL = 'tanishqlalwani202@gmail.com';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_REPO_PART_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const SAFE_ASSET_ID_RE = /^[0-9]{1,20}$/;

// Inlined pure helpers (avoids cross-directory src/lib imports on Vercel serverless)
const MAX_GITHUB_RELEASE_ASSETS = 1000;

interface ReleaseSummaryLike {
  id: number;
  tag_name: string;
  draft?: boolean;
  created_at?: string;
  assets?: Array<{ id: number; name: string }>;
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseReleaseBucketNumber(tagName: string, baseTag: string): number | null {
  const cleanTag = (tagName || '').trim();
  const cleanBase = (baseTag || '').trim();
  if (!cleanTag || !cleanBase) return null;
  if (cleanTag.toLowerCase() === cleanBase.toLowerCase()) return 1;
  const re = new RegExp(`^${escapeRegExp(cleanBase)}-v(\\d+)$`, 'i');
  const match = cleanTag.match(re);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num >= 1 ? num : null;
}

function buildRolloverTagName(baseTag: string, bucketNumber: number): string {
  const cleanBase = (baseTag || '').trim();
  if (bucketNumber <= 1) return cleanBase;
  return `${cleanBase}-v${bucketNumber}`;
}

function findNextAvailableRolloverTag(
  baseTag: string,
  startingBucket: number,
  existingTagsLower: Set<string>
): { tag: string; bucketNumber: number } {
  let bucket = Math.max(1, startingBucket);
  let candidate = buildRolloverTagName(baseTag, bucket);
  while (existingTagsLower.has(candidate.toLowerCase())) {
    bucket += 1;
    candidate = buildRolloverTagName(baseTag, bucket);
  }
  return { tag: candidate, bucketNumber: bucket };
}

function getMatchingReleasesForBaseTag<T extends ReleaseSummaryLike>(
  releases: T[],
  baseTag: string
): T[] {
  return releases
    .map((release) => ({
      release,
      bucket: parseReleaseBucketNumber(release.tag_name, baseTag),
    }))
    .filter((entry): entry is { release: T; bucket: number } => !entry.release.draft && entry.bucket !== null)
    .sort((a, b) => a.bucket - b.bucket)
    .map((entry) => entry.release);
}

type ReleaseRolloverDecision<T extends ReleaseSummaryLike> =
  | { action: 'reuse'; release: T; bucketNumber: number; currentAssetCount: number }
  | { action: 'create'; targetTag: string; bucketNumber: number; currentAssetCount: number };

function selectReleaseOrNextTag<T extends ReleaseSummaryLike>(
  releases: T[],
  baseTag: string,
  maxAssets = MAX_GITHUB_RELEASE_ASSETS
): ReleaseRolloverDecision<T> {
  const existingTagsLower = new Set(releases.map((r) => String(r.tag_name || '').trim().toLowerCase()));
  const matching = releases
    .map((release) => ({
      release,
      bucket: parseReleaseBucketNumber(release.tag_name, baseTag),
    }))
    .filter((entry): entry is { release: T; bucket: number } => !entry.release.draft && entry.bucket !== null)
    .sort((a, b) => b.bucket - a.bucket);

  if (matching.length === 0) {
    const first = findNextAvailableRolloverTag(baseTag, 1, existingTagsLower);
    return { action: 'create', targetTag: first.tag, bucketNumber: first.bucketNumber, currentAssetCount: 0 };
  }
  const latest = matching[0];
  const count = Array.isArray(latest.release.assets) ? latest.release.assets.length : 0;
  if (count < maxAssets) {
    return { action: 'reuse', release: latest.release, bucketNumber: latest.bucket, currentAssetCount: count };
  }
  const next = findNextAvailableRolloverTag(baseTag, latest.bucket + 1, existingTagsLower);
  return { action: 'create', targetTag: next.tag, bucketNumber: next.bucketNumber, currentAssetCount: count };
}

interface SuspendedUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'member' | 'admin' | 'owner';
  status: 'suspended';
  updatedAt: string;
}

function clampStr(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : '';
  return (str || fallback).slice(0, maxLen);
}

function normalizeUserRole(raw: unknown): 'member' | 'admin' | 'owner' {
  const lower = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (lower === 'owner') return 'owner';
  if (lower === 'admin') return 'admin';
  return 'member';
}

function buildSuspendedUsersArchive(
  records: Array<{
    uid?: unknown;
    email?: unknown;
    displayName?: unknown;
    role?: unknown;
    status?: unknown;
    updatedAt?: unknown;
  }>,
  updatedBy = 'admin',
  updatedAt = new Date().toISOString()
): { updatedAt: string; updatedBy: string; count: number; suspendedUsers: SuspendedUserRecord[] } {
  const byUid = new Map<string, SuspendedUserRecord>();
  for (const row of records) {
    if (!row) continue;
    const uid = clampStr(row.uid, 128);
    if (!uid) continue;
    const status = typeof row.status === 'string' ? row.status.trim().toLowerCase() : 'suspended';
    if (status !== 'suspended') continue;
    const email = clampStr(row.email, 256).toLowerCase();
    if (email === OWNER_EMAIL) continue;
    byUid.set(uid, {
      uid,
      email,
      displayName: clampStr(row.displayName, 80, 'Member'),
      role: normalizeUserRole(row.role),
      status: 'suspended',
      updatedAt: clampStr(row.updatedAt, 64, updatedAt),
    });
  }
  const suspendedUsers = Array.from(byUid.values()).sort((a, b) => {
    const cmp = a.email.localeCompare(b.email);
    return cmp !== 0 ? cmp : a.uid.localeCompare(b.uid);
  });
  return { updatedAt, updatedBy: clampStr(updatedBy, 128, 'admin'), count: suspendedUsers.length, suspendedUsers };
}

const ALLOWED_COURSE_EXTENSIONS = new Set([
  '.zip',
  '.pdf',
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mkv',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.docx',
  '.pptx',
  '.xlsx',
  '.txt',
  '.md',
  '.csv',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

const ALLOWED_THUMBNAIL_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv']);
const SKILL_DEMO_COURSE_ID_RE = /^skill_demo_([a-zA-Z0-9_-]{1,128})$/;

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

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

function getModuleDir(): string | null {
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return null;
  }
}

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  const modDir = getModuleDir();
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    ...(modDir ? [path.resolve(modDir, '../../firebase-applet-config.json')] : []),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf-8')) as Partial<FirebaseAppletConfig>;
        if (parsed.projectId && parsed.firestoreDatabaseId) {
          return {
            projectId: parsed.projectId,
            firestoreDatabaseId: parsed.firestoreDatabaseId,
          };
        }
      }
    } catch {
      // Try next candidate
    }
  }
  return {
    projectId: 'skillswap-80174',
    firestoreDatabaseId: 'ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0',
  };
}

const FIREBASE_APPLET_CONFIG = loadFirebaseAppletConfig();

// Zero-dependency Firebase ID token verifier (RS256 against Google public x509 certs)
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedFirebaseCerts && Date.now() < cachedFirebaseCerts.expiresAt) {
    return cachedFirebaseCerts.certs;
  }
  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase verification keys (${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(Math.max(Number(maxAgeMatch[1]), 60), 21600) : 3600;
  cachedFirebaseCerts = {
    certs,
    expiresAt: Date.now() + maxAgeSec * 1000,
  };
  return certs;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  const buf = Buffer.from(segment, 'base64url');
  const parsed = JSON.parse(buf.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Malformed JWT segment.');
  }
  return parsed as Record<string, unknown>;
}

interface VerifiedJwtClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseIdTokenRS256(idToken: string, projectId: string): Promise<VerifiedJwtClaims> {
  const segments = idToken.split('.');
  if (segments.length !== 3 || !segments[0] || !segments[1] || !segments[2]) {
    throw new Error('Invalid JWT format.');
  }
  const [headerB64, payloadB64, sigB64] = segments;
  const header = decodeBase64UrlJson(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing key ID.');
  }
  const payload = decodeBase64UrlJson(payloadB64);

  let certs = await getFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown JWT signing key.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, Buffer.from(sigB64, 'base64url'));
  if (!signatureValid) {
    throw new Error('Invalid JWT signature.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const skewSec = 5;
  const exp = Number(payload.exp);
  const iat = Number(payload.iat);
  if (!Number.isFinite(exp) || exp + skewSec <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (!Number.isFinite(iat) || iat - skewSec > nowSec) {
    throw new Error('Firebase ID token issued-at time is invalid.');
  }
  if (payload.auth_time !== undefined) {
    const authTime = Number(payload.auth_time);
    if (!Number.isFinite(authTime) || authTime - skewSec > nowSec) {
      throw new Error('Firebase ID token auth_time is invalid.');
    }
  }
  if (payload.aud !== projectId) {
    throw new Error('Firebase ID token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Firebase ID token issuer mismatch.');
  }
  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!uid || uid.length > 128) {
    throw new Error('Firebase ID token missing valid subject.');
  }

  return {
    uid,
    email: typeof payload.email === 'string' ? payload.email.toLowerCase() : '',
    emailVerified: Boolean(payload.email_verified),
  };
}

// Lazily loads firebase-admin ONLY when FIREBASE_SERVICE_ACCOUNT_KEY JSON is provided
interface MinimalAdminFirestore {
  doc(docPath: string): { get(): Promise<{ exists: boolean; id: string; data(): Record<string, unknown> | undefined }> };
  collection(name: string): {
    limit(n: number): {
      get(): Promise<{ docs: Array<{ id: string; data(): Record<string, unknown> | undefined }> }>;
    };
  };
}

let cachedAdminDb: MinimalAdminFirestore | null | undefined;

async function getOptionalAdminDb(): Promise<MinimalAdminFirestore | null> {
  if (cachedAdminDb !== undefined) return cachedAdminDb;
  const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!saRaw || !saRaw.trim().startsWith('{')) {
    cachedAdminDb = null;
    return null;
  }
  try {
    const [{ cert, getApp, getApps, initializeApp }, { getFirestore }] = await Promise.all([
      import('firebase-admin/app'),
      import('firebase-admin/firestore'),
    ]);
    const parsed = JSON.parse(saRaw);
    const app =
      getApps().length === 0
        ? initializeApp({ credential: cert(parsed), projectId: FIREBASE_APPLET_CONFIG.projectId })
        : getApp();
    cachedAdminDb = getFirestore(app, FIREBASE_APPLET_CONFIG.firestoreDatabaseId) as unknown as MinimalAdminFirestore;
    return cachedAdminDb;
  } catch {
    cachedAdminDb = null;
    return null;
  }
}

export interface ServerGithubRepoConfig {
  token: string;
  owner: string;
  thumbnailsRepo: string;
  thumbnailsBranch: string;
  thumbnailsFolder: string;
  privateCourseRepo: string;
  releaseTagPrefix: string;
}

function readAppTsxPrivatePlaceholders(): {
  githubOwner?: string;
  thumbnailsRepo?: string;
  thumbnailsBranch?: string;
  thumbnailsFolder?: string;
  privateCourseRepo?: string;
  releaseTagPrefix?: string;
  firebaseProjectId?: string;
  firestoreDatabaseId?: string;
  legacyUsername?: string;
  legacyRepoId?: string;
} {
  const modDir = getModuleDir();
  const candidates = [
    path.resolve(process.cwd(), 'src/App.tsx'),
    ...(modDir ? [path.resolve(modDir, '../../src/App.tsx')] : []),
  ];
  for (const p of candidates) {
    try {
      if (!fs.existsSync(p)) continue;
      const src = fs.readFileSync(p, 'utf-8');
      const blockMatch = src.match(/(?:SKILLSWAP|KNACKBIT)_PRIVATE_COURSE_PLACEHOLDERS\s*=\s*\{([\s\S]*?)\}/);
      const legacyMatch = src.match(/SKILLSWAP_CONFIG_PLACEHOLDERS\s*=\s*\{([\s\S]*?)\}/);
      const block = blockMatch ? blockMatch[1] : '';
      const legacyBlock = legacyMatch ? legacyMatch[1] : '';

      const owner = block.match(/githubOwner:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const thumbs = block.match(/thumbnailsRepo:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const thumbsBranch = block.match(/thumbnailsBranch:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const thumbsFolder = block.match(/thumbnailsFolder:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const priv = block.match(/privateCourseRepo:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const prefix = block.match(/releaseTagPrefix:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const fbProj = block.match(/firebaseProjectId:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const fsDb = block.match(/firestoreDatabaseId:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const legacyUsername = legacyBlock.match(/githubUsername:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const legacyRepoId = legacyBlock.match(/githubRepoId:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      return {
        githubOwner: owner,
        thumbnailsRepo: thumbs,
        thumbnailsBranch: thumbsBranch,
        thumbnailsFolder: thumbsFolder,
        privateCourseRepo: priv,
        releaseTagPrefix: prefix,
        firebaseProjectId: fbProj,
        firestoreDatabaseId: fsDb,
        legacyUsername,
        legacyRepoId,
      };
    } catch {
      // Ignore read errors
    }
  }
  return {};
}

function cleanConfigVal(val: string | undefined): string {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed.startsWith('YOUR_')) return '';
  return trimmed;
}

function sanitizeRepoFolder(raw: string): string {
  const cleaned = raw
    .split('/')
    .map((seg) => seg.trim().replace(/[^a-zA-Z0-9._-]/g, ''))
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned || 'thumbnails';
}

export function resolveGithubRepoSettings(): ServerGithubRepoConfig {
  const fromApp = readAppTsxPrivatePlaceholders();
  const token =
    cleanConfigVal(process.env.GITHUB_SECRET_TOKEN) ||
    cleanConfigVal(process.env.GITHUB_TOKEN) ||
    cleanConfigVal(process.env.GITHUB_PAT_TOKEN);
  const owner =
    cleanConfigVal(process.env.GITHUB_OWNER) ||
    cleanConfigVal(process.env.GITHUB_USERNAME) ||
    cleanConfigVal(fromApp.githubOwner) ||
    cleanConfigVal(fromApp.legacyUsername) ||
    'rdpaction7';
  const thumbnailsRepo =
    cleanConfigVal(process.env.GITHUB_THUMBNAILS_REPO) ||
    cleanConfigVal(process.env.GITHUB_REPO_ID) ||
    cleanConfigVal(fromApp.thumbnailsRepo) ||
    'Skillswpa';
  const thumbnailsBranch = cleanConfigVal(fromApp.thumbnailsBranch) || '';
  const thumbnailsFolder = sanitizeRepoFolder(cleanConfigVal(fromApp.thumbnailsFolder) || 'thumbnails');
  const privateCourseRepo =
    cleanConfigVal(process.env.GITHUB_PRIVATE_COURSE_REPO) ||
    cleanConfigVal(process.env.GITHUB_PRIVATE_REPO) ||
    cleanConfigVal(fromApp.privateCourseRepo) ||
    'course';
  const releaseTagPrefix = cleanConfigVal(fromApp.releaseTagPrefix) || 'course-';

  return {
    token,
    owner,
    thumbnailsRepo,
    thumbnailsBranch,
    thumbnailsFolder,
    privateCourseRepo,
    releaseTagPrefix,
  };
}

interface ServerSupabaseConfig {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  edgeSecret: string;
  edgeUrl: string;
  edgeFunctionName: string;
}

function resolveSupabaseServerConfig(): ServerSupabaseConfig {
  const rawEdgeUrl = (
    cleanConfigVal(process.env.SUPABASE_EDGE_URL) ||
    cleanConfigVal(process.env.FUNCTION_EDGE_URL)
  ).replace(/\/+$/, '');

  let url = (
    cleanConfigVal(process.env.SUPABASE_URL) ||
    cleanConfigVal(process.env.FUNCTION_URL) ||
    cleanConfigVal(process.env.VITE_SUPABASE_URL)
  ).replace(/\/+$/, '');

  if (!url && rawEdgeUrl) {
    try {
      url = new URL(rawEdgeUrl).origin;
    } catch {
      // Ignore malformed URL
    }
  }

  const anonKey =
    cleanConfigVal(process.env.SUPABASE_ANON_KEY) ||
    cleanConfigVal(process.env.FUNCTION_ANON_KEY) ||
    cleanConfigVal(process.env.VITE_SUPABASE_ANON_KEY);
  const serviceRoleKey =
    cleanConfigVal(process.env.SUPABASE_SECRET_KEY) ||
    cleanConfigVal(process.env.SUPABASE_SERVICE_ROLE_KEY) ||
    cleanConfigVal(process.env.FUNCTION_SECRET_KEY);
  const edgeSecret =
    cleanConfigVal(process.env.SUPABASE_EDGE_SECRET) ||
    cleanConfigVal(process.env.FUNCTION_EDGE_SECRET);
  const edgeFunctionName =
    cleanConfigVal(process.env.FUNCTION_NAME) ||
    cleanConfigVal(process.env.SUPABASE_EDGE_FUNCTION) ||
    'knackbit-sync';
  const edgeUrl =
    rawEdgeUrl ||
    (url ? `${url}/functions/v1/${encodeURIComponent(edgeFunctionName)}` : '');

  return { url, anonKey, serviceRoleKey, edgeSecret, edgeUrl, edgeFunctionName };
}

async function callServerSupabaseRpc<T>(
  fnName: string,
  params: Record<string, unknown>,
  options?: { useServiceRole?: boolean }
): Promise<{ ok: boolean; data?: T; error?: string }> {
  const cfg = resolveSupabaseServerConfig();
  const key = options?.useServiceRole ? cfg.serviceRoleKey || cfg.anonKey : cfg.anonKey || cfg.serviceRoleKey;
  if (!cfg.url || !key) {
    return { ok: false, error: 'Supabase URL or API key is not configured on the server.' };
  }

  const res = await fetch(`${cfg.url}/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { ok: false, error: txt || `Supabase RPC ${fnName} failed (${res.status}).` };
  }

  const data = (await res.json()) as T;
  return { ok: true, data };
}

async function callServerSupabaseEdgeFunction<T>(
  payload: Record<string, unknown>,
  callerFirebaseIdToken?: string
): Promise<{ ok: boolean; data?: T; skipped?: boolean; error?: string }> {
  const cfg = resolveSupabaseServerConfig();
  const authKey = cfg.anonKey || cfg.serviceRoleKey;
  if (!cfg.edgeUrl || !authKey) {
    return {
      ok: true,
      skipped: true,
      error: 'SUPABASE_EDGE_URL / SUPABASE_ANON_KEY (or FUNCTION_*) is not configured in Vercel Environment Variables.',
    };
  }

  const headers: Record<string, string> = {
    apikey: authKey,
    Authorization: `Bearer ${authKey}`,
    'Content-Type': 'application/json',
  };
  if (cfg.edgeSecret) {
    headers['x-knackbit-edge-secret'] = cfg.edgeSecret;
  }
  if (callerFirebaseIdToken) {
    headers['x-firebase-token'] = callerFirebaseIdToken;
  }

  const res = await fetch(cfg.edgeUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const txt = await res.text().catch(() => '');
  let parsed: (T & { error?: string }) | null = null;
  try {
    parsed = txt ? ((JSON.parse(txt) as T & { error?: string })) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    return {
      ok: false,
      error: parsed?.error || `Supabase Edge Function ${cfg.edgeFunctionName} failed (${res.status}): ${txt.slice(0, 180)}`,
    };
  }

  return { ok: true, data: (parsed ?? {}) as T };
}

function buildCorsHeaders(req: Request): Headers {
  const headers = new Headers();
  const origin = (req.headers.get('origin') || '').trim();
  const host = (req.headers.get('host') || '').trim();

  let allowed = false;
  if (origin) {
    try {
      const parsed = new URL(origin);
      const hostname = parsed.hostname.toLowerCase();
      if (
        origin === 'https://skillswap.is-a.dev' ||
        origin === 'https://www.skillswap.is-a.dev' ||
        origin === 'https://knackbit.is-a.dev' ||
        origin === 'https://www.knackbit.is-a.dev' ||
        origin === 'http://localhost:3000' ||
        origin === 'http://127.0.0.1:3000' ||
        origin === 'https://localhost' ||
        origin === 'capacitor://localhost' ||
        (host && parsed.host === host) ||
        hostname.endsWith('.vercel.app') ||
        hostname.endsWith('.run.app')
      ) {
        allowed = true;
      }
    } catch {
      allowed = false;
    }
  }

  if (allowed && origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  headers.set(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, x-file-name, x-course-id, x-asset-id, x-course-title, x-public-kind, x-certificate-code'
  );
  headers.set('X-Content-Type-Options', 'nosniff');
  return headers;
}

export function jsonResponse(req: Request, body: unknown, status = 200): Response {
  const headers = buildCorsHeaders(req);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

export function handleOptions(req: Request): Response {
  return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
}

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  idToken: string;
}

export async function verifyCaller(
  req: Request,
  options?: { allowSuspended?: boolean }
): Promise<VerifiedCaller> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    throw new HttpError(401, 'Missing Firebase Bearer authentication token.');
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    throw new HttpError(401, 'Empty Firebase authentication token.');
  }

  let caller: VerifiedCaller;
  try {
    const decoded = await verifyFirebaseIdTokenRS256(idToken, FIREBASE_APPLET_CONFIG.projectId);
    caller = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: decoded.emailVerified,
      idToken,
    };
  } catch {
    throw new HttpError(401, 'Invalid or expired Firebase ID token.');
  }

  if (!options?.allowSuspended) {
    const suspended = await isCallerSuspendedOnServer(caller);
    if (suspended) {
      throw new HttpError(403, 'Your account has been suspended. All platform actions are disabled.');
    }
  }

  return caller;
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// -----------------------------------------------------------------------------
// Firestore REST helpers (works on all projects using caller verified ID token)
// -----------------------------------------------------------------------------
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_APPLET_CONFIG.projectId}/databases/${FIREBASE_APPLET_CONFIG.firestoreDatabaseId}/documents`;

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) return (val.arrayValue.values || []).map(decodeFirestoreValue);
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export async function readFirestoreDoc(docPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const db = await getOptionalAdminDb();
  if (db) {
    try {
      const snap = await db.doc(docPath).get();
      if (!snap.exists) return null;
      return { _id: snap.id, ...(snap.data() || {}) };
    } catch {
      // Fallback to caller-token REST query if ADC unavailable
    }
  }

  const res = await fetch(`${FIRESTORE_REST_BASE}/${docPath}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) return null;
  const json = (await res.json()) as { name?: string; fields?: Record<string, FirestoreValue> };
  const out: Record<string, unknown> = {
    _id: (json.name || '').split('/').pop() || '',
  };
  for (const [k, v] of Object.entries(json.fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function listFirestoreCollection(
  collectionName: string,
  idToken: string,
  maxDocs = 500
): Promise<Record<string, unknown>[]> {
  const db = await getOptionalAdminDb();
  if (db) {
    try {
      const snap = await db.collection(collectionName).limit(maxDocs).get();
      return snap.docs.map((d) => ({ _id: d.id, ...(d.data() || {}) }));
    } catch {
      // Fallback to caller-token REST list if ADC unavailable
    }
  }

  const docs: Record<string, unknown>[] = [];
  let pageToken = '';
  while (docs.length < maxDocs) {
    const pageSize = Math.min(100, maxDocs - docs.length);
    const params = new URLSearchParams({ pageSize: String(pageSize) });
    if (pageToken) params.set('pageToken', pageToken);

    const res = await fetch(`${FIRESTORE_REST_BASE}/${collectionName}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!res.ok) break;
    const json = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, FirestoreValue> }>;
      nextPageToken?: string;
    };
    for (const docItem of json.documents || []) {
      const row: Record<string, unknown> = {
        _id: (docItem.name || '').split('/').pop() || '',
      };
      for (const [k, v] of Object.entries(docItem.fields || {})) {
        row[k] = decodeFirestoreValue(v);
      }
      docs.push(row);
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }

  return docs;
}

export async function isCallerSuspendedOnServer(
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string },
  _options?: { skipCache?: boolean; req?: Request }
): Promise<boolean> {
  if (caller.emailVerified && caller.email.toLowerCase() === OWNER_EMAIL) {
    return false;
  }

  try {
    const userDoc = await readFirestoreDoc(`users/${caller.uid}`, caller.idToken);
    if (userDoc && String(userDoc.status || '').toLowerCase() === 'suspended') {
      return true;
    }
  } catch {
    // Continue to Supabase RPC check
  }

  try {
    const rpcRes = await callServerSupabaseRpc<boolean>('is_user_suspended', {
      p_uid: caller.uid,
      p_email: caller.email,
    });
    if (rpcRes.ok && rpcRes.data === true) {
      return true;
    }
  } catch {
    // Fail open only after Firestore check passed and Supabase is not configured/reachable
  }

  return false;
}

interface CourseAuthContext {
  courseExists: boolean;
  isSkillDemo: boolean;
  skillDemoOwnerUid: string;
  courseTitle: string;
  creatorId: string;
  courseStatus: string;
  coursePrice: number;
  isOwnerRank: boolean;
  isAdmin: boolean;
  isCourseCreator: boolean;
  hasPurchased: boolean;
  canManage: boolean;
  canDownload: boolean;
}

export async function checkCourseAccess(courseId: string, caller: VerifiedCaller): Promise<CourseAuthContext> {
  if (!SAFE_ID_RE.test(courseId)) {
    throw new HttpError(400, 'Invalid courseId format.');
  }

  const isOwnerRank = caller.emailVerified && caller.email === OWNER_EMAIL;
  const adminDoc = isOwnerRank ? null : await readFirestoreDoc(`admins/${caller.uid}`, caller.idToken);
  const isAdmin = isOwnerRank || Boolean(adminDoc);

  const skillDemoMatch = courseId.match(SKILL_DEMO_COURSE_ID_RE);
  if (skillDemoMatch) {
    const ownerUid = skillDemoMatch[1];
    const isDemoOwner = caller.uid === ownerUid;
    return {
      courseExists: true,
      isSkillDemo: true,
      skillDemoOwnerUid: ownerUid,
      courseTitle: 'SkillSwapper Verification Demo',
      creatorId: ownerUid,
      courseStatus: 'verification',
      coursePrice: 0,
      isOwnerRank,
      isAdmin,
      isCourseCreator: isDemoOwner,
      hasPurchased: false,
      canManage: isAdmin || isDemoOwner,
      canDownload: isAdmin || isDemoOwner,
    };
  }

  const courseDoc = await readFirestoreDoc(`courses/${courseId}`, caller.idToken);
  if (!courseDoc) {
    return {
      courseExists: false,
      isSkillDemo: false,
      skillDemoOwnerUid: '',
      courseTitle: '',
      creatorId: '',
      courseStatus: '',
      coursePrice: 0,
      isOwnerRank,
      isAdmin,
      isCourseCreator: false,
      hasPurchased: false,
      canManage: isAdmin,
      canDownload: isAdmin,
    };
  }

  const creatorId = String(courseDoc.creatorId || '');
  const courseStatus = String(courseDoc.status || '');
  const coursePrice = Number(courseDoc.price ?? 0);
  const courseTitle = String(courseDoc.title || '');
  const isCourseCreator = creatorId === caller.uid;

  const enrollDoc = await readFirestoreDoc(`enrollments/${courseId}_${caller.uid}`, caller.idToken);
  const hasEnrollmentRecord = Boolean(
    enrollDoc &&
      String(enrollDoc.userId || '') === caller.uid &&
      String(enrollDoc.courseId || '') === courseId
  );
  const pricePaid = Number(enrollDoc?.pricePaid ?? 0);
  const hasPurchased =
    hasEnrollmentRecord && (coursePrice <= 0 || pricePaid >= coursePrice);

  const canManage = isAdmin || isCourseCreator;
  const canDownload = canManage || (courseStatus === 'approved' && hasPurchased);

  return {
    courseExists: true,
    isSkillDemo: false,
    skillDemoOwnerUid: '',
    courseTitle,
    creatorId,
    courseStatus,
    coursePrice,
    isOwnerRank,
    isAdmin,
    isCourseCreator,
    hasPurchased,
    canManage,
    canDownload,
  };
}

// -----------------------------------------------------------------------------
// GitHub Release Operations (Private `course` Repo & Public `Skillswpa` Repo)
// Auto-creates a new release once the active release hits 1,000 items.
// -----------------------------------------------------------------------------
interface GithubReleaseAsset {
  id: number;
  name: string;
  size: number;
  content_type: string;
  browser_download_url?: string;
  created_at: string;
  updated_at: string;
}

interface GithubRelease {
  id: number;
  tag_name: string;
  name: string;
  body?: string;
  html_url?: string;
  created_at?: string;
  draft: boolean;
  upload_url: string;
  assets?: GithubReleaseAsset[];
}

export interface CoursePrivateFileSummary {
  id: number;
  name: string;
  displayName: string;
  size: number;
  contentType: string;
  kind: 'zip' | 'pdf' | 'video' | 'audio' | 'document' | 'image';
  createdAt: string;
  updatedAt: string;
  releaseTag: string;
  url: string;
}

function ghHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'SkillSwap-Course-Storage',
    ...extra,
  };
}

function requireConfiguredPrivateStorage(): ServerGithubRepoConfig {
  const cfg = resolveGithubRepoSettings();
  if (!cfg.token) {
    throw new HttpError(
      503,
      'Server GITHUB_SECRET_TOKEN environment variable is not configured in Vercel.'
    );
  }
  if (!cfg.privateCourseRepo) {
    throw new HttpError(
      503,
      'Private course repository is not configured. Set GITHUB_PRIVATE_COURSE_REPO in Vercel.'
    );
  }
  if (!SAFE_REPO_PART_RE.test(cfg.owner) || !SAFE_REPO_PART_RE.test(cfg.privateCourseRepo)) {
    throw new HttpError(500, 'Invalid repository owner or private repository configuration.');
  }
  return cfg;
}

function requireConfiguredThumbnailsStorage(): ServerGithubRepoConfig {
  const cfg = resolveGithubRepoSettings();
  if (!cfg.token) {
    throw new HttpError(
      503,
      'Server GITHUB_SECRET_TOKEN environment variable is not configured in Vercel.'
    );
  }
  if (!SAFE_REPO_PART_RE.test(cfg.owner) || !SAFE_REPO_PART_RE.test(cfg.thumbnailsRepo)) {
    throw new HttpError(500, 'Invalid public repository configuration.');
  }
  return cfg;
}

function parseReleaseCreatorUid(releaseBody: string | undefined): string {
  if (!releaseBody) return '';
  try {
    const parsed = JSON.parse(releaseBody) as { creatorId?: string };
    return typeof parsed.creatorId === 'string' ? parsed.creatorId : '';
  } catch {
    return '';
  }
}

async function listRepoReleases(
  cfg: ServerGithubRepoConfig,
  repoName: string,
  maxPages = 10
): Promise<GithubRelease[]> {
  const all: GithubRelease[] = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
      repoName
    )}/releases?per_page=100&page=${page}`;
    const res = await fetch(url, { headers: ghHeaders(cfg.token) });
    if (res.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
    if (res.status === 403) throw new HttpError(403, 'GitHub PAT lacks repository access permission (HTTP 403).');
    if (res.status === 404) {
      throw new HttpError(
        404,
        `Repository "${cfg.owner}/${repoName}" was not found or GITHUB_SECRET_TOKEN lacks access.`
      );
    }
    if (!res.ok) {
      const txt = await res.text();
      throw new HttpError(502, `GitHub Releases lookup failed (${res.status}): ${txt.slice(0, 200)}`);
    }
    const batch = (await res.json()) as GithubRelease[];
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

async function fetchReleaseByTagInRepo(
  cfg: ServerGithubRepoConfig,
  repoName: string,
  tag: string
): Promise<GithubRelease | null> {
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    repoName
  )}/releases/tags/${encodeURIComponent(tag)}`;

  const res = await fetch(url, { headers: ghHeaders(cfg.token) });
  if (res.status === 404) return null;
  if (res.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
  if (res.status === 403) throw new HttpError(403, 'GitHub PAT lacks repository access permission (HTTP 403).');
  if (!res.ok) {
    const txt = await res.text();
    throw new HttpError(502, `GitHub Releases lookup failed (${res.status}): ${txt.slice(0, 200)}`);
  }
  return (await res.json()) as GithubRelease;
}

async function createReleaseInRepo(
  cfg: ServerGithubRepoConfig,
  repoName: string,
  tag: string,
  releaseTitle: string,
  releaseBody: Record<string, unknown>
): Promise<GithubRelease> {
  const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    repoName
  )}/releases`;

  const payload = {
    tag_name: tag,
    name: releaseTitle.slice(0, 120),
    body: JSON.stringify(releaseBody),
    draft: false,
    prerelease: false,
  };

  let res = await fetch(releasesUrl, {
    method: 'POST',
    headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });

  if (res.status === 422) {
    // Initialize empty repo with README if no commits exist yet
    const initRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
        repoName
      )}/contents/README.md`,
      {
        method: 'PUT',
        headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: `Initialize SkillSwap storage in ${repoName}`,
          content: Buffer.from(`# SkillSwap Storage (${repoName})\n`).toString('base64'),
        }),
      }
    );
    if (initRes.ok) {
      res = await fetch(releasesUrl, {
        method: 'POST',
        headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
    }
  }

  if (res.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
  if (res.status === 403) throw new HttpError(403, 'GitHub PAT lacks write permission (HTTP 403).');
  if (res.status === 404) {
    throw new HttpError(
      404,
      `Repository "${cfg.owner}/${repoName}" was not found or GITHUB_SECRET_TOKEN lacks access.`
    );
  }

  if (!res.ok) {
    if (res.status === 422) {
      const retryExisting = await fetchReleaseByTagInRepo(cfg, repoName, tag);
      if (retryExisting) return retryExisting;
    }
    const errTxt = await res.text();
    throw new HttpError(502, `Could not create release in ${repoName} (${res.status}): ${errTxt.slice(0, 200)}`);
  }

  return (await res.json()) as GithubRelease;
}

async function ensureActiveRolloverReleaseInRepo(params: {
  cfg: ServerGithubRepoConfig;
  repoName: string;
  baseTag: string;
  releaseTitleBase: string;
  releaseBody: Record<string, unknown>;
}): Promise<GithubRelease> {
  const { cfg, repoName, baseTag, releaseTitleBase, releaseBody } = params;
  const releases = await listRepoReleases(cfg, repoName);
  const decision = selectReleaseOrNextTag(releases, baseTag, MAX_GITHUB_RELEASE_ASSETS);

  if (decision.action === 'reuse') {
    return decision.release;
  }

  const title =
    decision.bucketNumber <= 1
      ? releaseTitleBase
      : `${releaseTitleBase} · Part ${decision.bucketNumber}`;
  return createReleaseInRepo(cfg, repoName, decision.targetTag, title, {
    ...releaseBody,
    bucketNumber: decision.bucketNumber,
    maxAssetsPerRelease: MAX_GITHUB_RELEASE_ASSETS,
  });
}

async function fetchCourseReleases(
  cfg: ServerGithubRepoConfig,
  courseId: string
): Promise<GithubRelease[]> {
  const baseTag = `${cfg.releaseTagPrefix}${courseId}`;
  const all = await listRepoReleases(cfg, cfg.privateCourseRepo);
  return getMatchingReleasesForBaseTag(all, baseTag);
}

async function ensureActiveCourseReleaseForUpload(
  cfg: ServerGithubRepoConfig,
  courseId: string,
  creatorUid: string,
  courseTitle: string
): Promise<GithubRelease> {
  const baseTag = `${cfg.releaseTagPrefix}${courseId}`;
  const releaseTitleBase = courseTitle ? `Course Vault · ${courseTitle.slice(0, 80)}` : `Course Vault · ${courseId}`;
  return ensureActiveRolloverReleaseInRepo({
    cfg,
    repoName: cfg.privateCourseRepo,
    baseTag,
    releaseTitleBase,
    releaseBody: { courseId, creatorId: creatorUid, managedBy: 'skillswap' },
  });
}

function sanitizeCourseFilename(rawName: string): string {
  const base = path.basename(rawName || 'course_file.bin')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '');
  return base || `course_file_${Date.now()}.bin`;
}

function validateAllowedCourseFile(filename: string, sizeBytes: number): void {
  if (sizeBytes <= 0) {
    throw new HttpError(400, 'File payload is empty.');
  }
  const ext = path.extname(filename).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext) || !ALLOWED_COURSE_EXTENSIONS.has(ext)) {
    throw new HttpError(
      400,
      `Unsupported course file type (${ext || 'unknown'}). Allowed: ZIP, PDF, video (MP4/WebM/MOV), audio, documents, or images.`
    );
  }
}

function inferCourseFileKind(filename: string): CoursePrivateFileSummary['kind'] {
  const lower = filename.toLowerCase();
  if (/\.(zip|tgz|gz)$/.test(lower)) return 'zip';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.(mp4|webm|mov|m4v|mkv)$/.test(lower)) return 'video';
  if (/\.(mp3|wav|m4a|ogg)$/.test(lower)) return 'audio';
  if (/\.(png|jpe?g|webp)$/.test(lower)) return 'image';
  return 'document';
}

function inferMimeType(filename: string, fallback = 'application/octet-stream'): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.m4v')) return 'video/x-m4v';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.ogg')) return 'audio/ogg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain; charset=utf-8';
  return fallback;
}

function stripUniquePrefix(assetName: string): string {
  const stripped = assetName.replace(/^[0-9]{10,14}_[a-f0-9]{4,8}__/, '');
  return stripped || assetName;
}

function buildPrivateCourseDownloadUrl(courseId: string, assetId: number, displayName: string): string {
  return `/api/course-files/download?courseId=${encodeURIComponent(courseId)}&assetId=${encodeURIComponent(
    String(assetId)
  )}&filename=${encodeURIComponent(displayName)}`;
}

function mapAssetSummary(
  asset: GithubReleaseAsset,
  releaseTag: string,
  courseId: string
): CoursePrivateFileSummary {
  const displayName = stripUniquePrefix(asset.name);
  return {
    id: asset.id,
    name: asset.name,
    displayName,
    size: asset.size,
    contentType: asset.content_type || inferMimeType(displayName),
    kind: inferCourseFileKind(displayName),
    createdAt: asset.created_at,
    updatedAt: asset.updated_at,
    releaseTag,
    url: buildPrivateCourseDownloadUrl(courseId, asset.id, displayName),
  };
}

async function extractUploadedFileFromRequest(
  req: Request,
  requiredCourseId = true
): Promise<{
  courseId: string;
  assetId: string;
  courseTitle: string;
  publicKind: string;
  certificateCode: string;
  filename: string;
  contentType: string;
  bytes: Buffer;
}> {
  const contentTypeHeader = (req.headers.get('content-type') || '').toLowerCase();
  const url = new URL(req.url, 'http://localhost');

  if (contentTypeHeader.includes('multipart/form-data')) {
    const form = await req.formData();
    const courseId = String(form.get('courseId') || url.searchParams.get('courseId') || '').trim();
    const assetId = String(form.get('assetId') || url.searchParams.get('assetId') || '').trim();
    const courseTitle = String(form.get('courseTitle') || '').trim();
    const publicKind = String(form.get('publicKind') || url.searchParams.get('publicKind') || '').trim().toLowerCase();
    const certificateCode = String(form.get('certificateCode') || url.searchParams.get('certificateCode') || '').trim();
    const fileEntry = form.get('file');
    if (!(fileEntry instanceof Blob)) {
      throw new HttpError(400, 'Missing uploaded file in form field "file".');
    }
    const rawName = 'name' in fileEntry && typeof fileEntry.name === 'string' ? fileEntry.name : 'course_file.bin';
    const bytes = Buffer.from(await fileEntry.arrayBuffer());
    if (requiredCourseId && !SAFE_ID_RE.test(courseId)) {
      throw new HttpError(400, 'Invalid or missing courseId.');
    }
    return {
      courseId,
      assetId,
      courseTitle,
      publicKind,
      certificateCode,
      filename: sanitizeCourseFilename(rawName),
      contentType: fileEntry.type || inferMimeType(rawName),
      bytes,
    };
  }

  const courseId = (req.headers.get('x-course-id') || url.searchParams.get('courseId') || '').trim();
  const assetId = (req.headers.get('x-asset-id') || url.searchParams.get('assetId') || '').trim();
  const courseTitle = decodeHeaderString(req.headers.get('x-course-title') || '');
  const publicKind = (req.headers.get('x-public-kind') || url.searchParams.get('publicKind') || '').trim().toLowerCase();
  const certificateCode = (req.headers.get('x-certificate-code') || url.searchParams.get('certificateCode') || '').trim();
  const rawName = decodeHeaderString(req.headers.get('x-file-name') || url.searchParams.get('filename') || 'course_file.bin');
  const bytes = Buffer.from(await req.arrayBuffer());

  if (requiredCourseId && !SAFE_ID_RE.test(courseId)) {
    throw new HttpError(400, 'Invalid or missing courseId.');
  }

  return {
    courseId,
    assetId,
    courseTitle,
    publicKind,
    certificateCode,
    filename: sanitizeCourseFilename(rawName),
    contentType: contentTypeHeader || inferMimeType(rawName),
    bytes,
  };
}

function decodeHeaderString(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

async function uploadAssetToRelease(
  cfg: ServerGithubRepoConfig,
  release: GithubRelease,
  filename: string,
  contentType: string,
  bytes: Buffer,
  options?: { exactPrefix?: string }
): Promise<{ ok: true; asset: GithubReleaseAsset } | { ok: false; status: number; message: string }> {
  const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
  const prefix = options?.exactPrefix ?? `${Date.now()}_${crypto.randomBytes(3).toString('hex')}__`;
  const assetName = `${prefix}${filename}`.slice(0, 220);

  const res = await fetch(`${uploadBase}?name=${encodeURIComponent(assetName)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': inferMimeType(filename, contentType),
      'User-Agent': 'SkillSwap-Course-Storage',
    },
    body: new Uint8Array(bytes),
  });

  if (res.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
  if (res.status === 403) throw new HttpError(403, 'GitHub PAT lacks Contents/Release write permission (HTTP 403).');

  const text = await res.text();
  let parsed: Partial<GithubReleaseAsset> & { message?: string } = {};
  try {
    parsed = JSON.parse(text) as Partial<GithubReleaseAsset> & { message?: string };
  } catch {
    parsed = {};
  }
  if (!res.ok || !parsed.id) {
    return {
      ok: false,
      status: res.status,
      message: parsed.message || `GitHub Release asset upload failed (${res.status}).`,
    };
  }
  return { ok: true, asset: parsed as GithubReleaseAsset };
}

async function uploadAssetToReleaseWithRollover(params: {
  cfg: ServerGithubRepoConfig;
  repoName: string;
  baseTag: string;
  releaseTitleBase: string;
  releaseBody: Record<string, unknown>;
  initialRelease: GithubRelease;
  filename: string;
  contentType: string;
  bytes: Buffer;
  exactPrefix?: string;
}): Promise<{ asset: GithubReleaseAsset; release: GithubRelease }> {
  const {
    cfg,
    repoName,
    baseTag,
    releaseTitleBase,
    releaseBody,
    initialRelease,
    filename,
    contentType,
    bytes,
    exactPrefix,
  } = params;

  const firstAttempt = await uploadAssetToRelease(
    cfg,
    initialRelease,
    filename,
    contentType,
    bytes,
    exactPrefix !== undefined ? { exactPrefix } : undefined
  );
  if (firstAttempt.ok) {
    return { asset: firstAttempt.asset, release: initialRelease };
  }

  // If current release rejected upload (e.g., hit GitHub 1000-asset cap or duplicate collision),
  // auto-create the next sequential release and retry upload once.
  if (firstAttempt.status === 422) {
    const allReleases = await listRepoReleases(cfg, repoName);
    const existingTagsLower = new Set(allReleases.map((r) => r.tag_name.toLowerCase()));
    const matching = getMatchingReleasesForBaseTag(allReleases, baseTag);
    const nextBucketStart = matching.length + 1;
    const next = findNextAvailableRolloverTag(baseTag, nextBucketStart, existingTagsLower);
    const rolloverRelease = await createReleaseInRepo(
      cfg,
      repoName,
      next.tag,
      `${releaseTitleBase} · Part ${next.bucketNumber}`,
      {
        ...releaseBody,
        bucketNumber: next.bucketNumber,
        rolledOverFrom: initialRelease.tag_name,
        maxAssetsPerRelease: MAX_GITHUB_RELEASE_ASSETS,
      }
    );

    const retryAttempt = await uploadAssetToRelease(
      cfg,
      rolloverRelease,
      filename,
      contentType,
      bytes,
      exactPrefix !== undefined ? { exactPrefix } : undefined
    );
    if (retryAttempt.ok) {
      return { asset: retryAttempt.asset, release: rolloverRelease };
    }
    throw new HttpError(502, retryAttempt.message);
  }

  throw new HttpError(502, firstAttempt.message);
}

async function deleteReleaseAssetById(cfg: ServerGithubRepoConfig, assetId: string): Promise<void> {
  const res = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
      cfg.privateCourseRepo
    )}/releases/assets/${encodeURIComponent(assetId)}`,
    {
      method: 'DELETE',
      headers: ghHeaders(cfg.token),
    }
  );
  if (res.status === 404) return;
  if (res.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
  if (res.status === 403) throw new HttpError(403, 'GitHub PAT lacks delete permission (HTTP 403).');
  if (!res.ok) {
    const txt = await res.text();
    throw new HttpError(502, `Failed to delete release asset (${res.status}): ${txt.slice(0, 200)}`);
  }
}

async function isAssetFreePreviewOnCourse(
  courseId: string,
  assetId: string,
  callerIdToken: string
): Promise<boolean> {
  const courseDoc = await readFirestoreDoc(`courses/${courseId}`, callerIdToken);
  if (!courseDoc || String(courseDoc.status || '') !== 'approved') return false;

  const assetNeedle = `assetId=${assetId}`;
  const previewVideoUrl = String(courseDoc.previewVideoUrl || '');
  if (previewVideoUrl.includes(assetNeedle)) return true;

  const lessons = await listFirestoreCollection(`courses/${courseId}/lessons`, callerIdToken, 200).catch(() => []);
  for (const lesson of lessons) {
    if (!lesson.isFreePreview) continue;
    const mediaUrl = String(lesson.mediaUrl || '');
    const altMediaUrl = String(lesson.altMediaUrl || '');
    if (mediaUrl.includes(assetNeedle) || altMediaUrl.includes(assetNeedle)) {
      return true;
    }
    const assets = Array.isArray(lesson.assets) ? lesson.assets : [];
    for (const a of assets) {
      if (a && typeof a === 'object' && String((a as { url?: unknown }).url || '').includes(assetNeedle)) {
        return true;
      }
    }
  }
  return false;
}

// -----------------------------------------------------------------------------
// Exported Endpoint Handlers (Shared by Vercel API routes & Express server.ts)
// -----------------------------------------------------------------------------

export async function handleCourseFilesStatus(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    await verifyCaller(req);
    const cfg = resolveGithubRepoSettings();
    return jsonResponse(req, {
      ok: true,
      tokenConfigured: Boolean(cfg.token),
      privateRepoConfigured: Boolean(cfg.privateCourseRepo),
      ready: Boolean(cfg.token && cfg.privateCourseRepo),
      githubOwner: cfg.owner,
      thumbnailsRepo: cfg.thumbnailsRepo,
      privateCourseRepo: cfg.privateCourseRepo || null,
      maxAssetsPerRelease: MAX_GITHUB_RELEASE_ASSETS,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Status check failed.' }, status);
  }
}

export async function handleCourseFilesList(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const url = new URL(req.url, 'http://localhost');
    const courseId = (url.searchParams.get('courseId') || '').trim();
    const access = await checkCourseAccess(courseId, caller);

    const cfg = resolveGithubRepoSettings();
    if (!cfg.token || !cfg.privateCourseRepo) {
      return jsonResponse(req, {
        ok: true,
        configured: false,
        courseId,
        canManage: access.canManage,
        canDownload: access.canDownload,
        hasPurchased: access.hasPurchased,
        locked: !access.canDownload,
        files: [],
      });
    }

    const releases = await fetchCourseReleases(cfg, courseId);
    const releaseCreatorUid = releases.map((r) => parseReleaseCreatorUid(r.body)).find(Boolean) || '';

    const effectiveCanManage = access.courseExists
      ? access.canManage
      : access.isAdmin || (releaseCreatorUid !== '' && releaseCreatorUid === caller.uid);
    const effectiveCanDownload = access.courseExists
      ? access.canDownload
      : effectiveCanManage;

    const mapped: CoursePrivateFileSummary[] = [];
    for (const rel of releases) {
      const rawAssets = Array.isArray(rel.assets) ? rel.assets : [];
      for (const asset of rawAssets) {
        mapped.push(mapAssetSummary(asset, rel.tag_name, courseId));
      }
    }

    if (!effectiveCanDownload) {
      return jsonResponse(req, {
        ok: true,
        configured: true,
        courseId,
        canManage: effectiveCanManage,
        canDownload: false,
        hasPurchased: access.hasPurchased,
        locked: true,
        fileCount: mapped.length,
        files: mapped.map((f) => ({
          id: 0,
          name: f.displayName,
          displayName: f.displayName,
          size: f.size,
          contentType: f.contentType,
          kind: f.kind,
          createdAt: f.createdAt,
          updatedAt: f.updatedAt,
          releaseTag: f.releaseTag,
          url: '',
        })),
      });
    }

    return jsonResponse(req, {
      ok: true,
      configured: true,
      courseId,
      canManage: effectiveCanManage,
      canDownload: true,
      hasPurchased: access.hasPurchased,
      locked: false,
      fileCount: mapped.length,
      files: mapped,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Unable to list course files.' }, status);
  }
}

export async function handleCourseFilesUpload(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const cfg = requireConfiguredPrivateStorage();
    const { courseId, courseTitle, filename, contentType, bytes } = await extractUploadedFileFromRequest(req, true);
    validateAllowedCourseFile(filename, bytes.length);

    const access = await checkCourseAccess(courseId, caller);
    if (access.courseExists && !access.canManage) {
      throw new HttpError(403, 'Only the course creator or an admin can upload course files.');
    }

    const existingReleases = await fetchCourseReleases(cfg, courseId);
    if (!access.courseExists && existingReleases.length > 0) {
      const releaseCreatorUid = existingReleases.map((r) => parseReleaseCreatorUid(r.body)).find(Boolean) || '';
      if (!access.isAdmin && releaseCreatorUid && releaseCreatorUid !== caller.uid) {
        throw new HttpError(403, 'You do not have permission to upload files to this draft course.');
      }
    }

    const effectiveTitle = access.courseTitle || courseTitle;
    const baseTag = `${cfg.releaseTagPrefix}${courseId}`;
    const releaseTitleBase = effectiveTitle ? `Course Vault · ${effectiveTitle.slice(0, 80)}` : `Course Vault · ${courseId}`;
    const activeRelease = await ensureActiveCourseReleaseForUpload(cfg, courseId, caller.uid, effectiveTitle);
    const { asset: uploaded, release: finalRelease } = await uploadAssetToReleaseWithRollover({
      cfg,
      repoName: cfg.privateCourseRepo,
      baseTag,
      releaseTitleBase,
      releaseBody: { courseId, creatorId: caller.uid, managedBy: 'skillswap' },
      initialRelease: activeRelease,
      filename,
      contentType,
      bytes,
    });

    return jsonResponse(req, {
      ok: true,
      courseId,
      repo: cfg.privateCourseRepo,
      releaseTag: finalRelease.tag_name,
      file: mapAssetSummary(uploaded, finalRelease.tag_name, courseId),
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Course file upload failed.' }, status);
  }
}

export async function handleCourseFilesReplace(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const cfg = requireConfiguredPrivateStorage();
    const { courseId, assetId, courseTitle, filename, contentType, bytes } = await extractUploadedFileFromRequest(req, true);
    if (!SAFE_ASSET_ID_RE.test(assetId)) {
      throw new HttpError(400, 'Invalid or missing assetId to replace.');
    }
    validateAllowedCourseFile(filename, bytes.length);

    const access = await checkCourseAccess(courseId, caller);
    if (access.courseExists && !access.canManage) {
      throw new HttpError(403, 'Only the course creator or an admin can replace course files.');
    }

    const releases = await fetchCourseReleases(cfg, courseId);
    if (releases.length === 0) {
      throw new HttpError(404, 'Course release archive not found.');
    }
    if (!access.courseExists) {
      const releaseCreatorUid = releases.map((r) => parseReleaseCreatorUid(r.body)).find(Boolean) || '';
      if (!access.isAdmin && releaseCreatorUid !== caller.uid) {
        throw new HttpError(403, 'You do not have permission to replace files on this course.');
      }
    }

    const ownsAssetInCourse = releases.some((r) =>
      (r.assets || []).some((a) => String(a.id) === String(assetId))
    );
    if (!ownsAssetInCourse) {
      throw new HttpError(404, 'Target file does not belong to this course.');
    }

    const effectiveTitle = access.courseTitle || courseTitle;
    const baseTag = `${cfg.releaseTagPrefix}${courseId}`;
    const releaseTitleBase = effectiveTitle ? `Course Vault · ${effectiveTitle.slice(0, 80)}` : `Course Vault · ${courseId}`;
    const activeRelease = await ensureActiveCourseReleaseForUpload(cfg, courseId, caller.uid, effectiveTitle);

    // Upload replacement first so failed uploads never lose existing content
    const { asset: newAsset, release: finalRelease } = await uploadAssetToReleaseWithRollover({
      cfg,
      repoName: cfg.privateCourseRepo,
      baseTag,
      releaseTitleBase,
      releaseBody: { courseId, creatorId: caller.uid, managedBy: 'skillswap' },
      initialRelease: activeRelease,
      filename,
      contentType,
      bytes,
    });
    await deleteReleaseAssetById(cfg, assetId);

    return jsonResponse(req, {
      ok: true,
      courseId,
      replacedAssetId: Number(assetId),
      repo: cfg.privateCourseRepo,
      releaseTag: finalRelease.tag_name,
      file: mapAssetSummary(newAsset, finalRelease.tag_name, courseId),
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Course file replacement failed.' }, status);
  }
}

export async function handleCourseFilesDelete(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const cfg = requireConfiguredPrivateStorage();
    const url = new URL(req.url, 'http://localhost');

    let courseId = (url.searchParams.get('courseId') || '').trim();
    let assetId = (url.searchParams.get('assetId') || '').trim();
    if ((!courseId || !assetId) && req.method !== 'GET') {
      try {
        const body = (await req.json()) as { courseId?: string; assetId?: string | number };
        if (!courseId && body.courseId) courseId = String(body.courseId).trim();
        if (!assetId && body.assetId !== undefined) assetId = String(body.assetId).trim();
      } catch {
        // Ignore non-JSON body
      }
    }

    if (!SAFE_ID_RE.test(courseId) || !SAFE_ASSET_ID_RE.test(assetId)) {
      throw new HttpError(400, 'Invalid courseId or assetId.');
    }

    const access = await checkCourseAccess(courseId, caller);
    if (access.courseExists && !access.canManage) {
      throw new HttpError(403, 'Only the course creator or an admin can delete course files.');
    }

    const releases = await fetchCourseReleases(cfg, courseId);
    if (releases.length === 0) {
      throw new HttpError(404, 'Course release archive not found.');
    }
    if (!access.courseExists) {
      const releaseCreatorUid = releases.map((r) => parseReleaseCreatorUid(r.body)).find(Boolean) || '';
      if (!access.isAdmin && releaseCreatorUid !== caller.uid) {
        throw new HttpError(403, 'You do not have permission to delete files from this course.');
      }
    }

    const ownsAssetInCourse = releases.some((r) =>
      (r.assets || []).some((a) => String(a.id) === String(assetId))
    );
    if (!ownsAssetInCourse) {
      throw new HttpError(404, 'Target file does not belong to this course.');
    }

    await deleteReleaseAssetById(cfg, assetId);
    return jsonResponse(req, {
      ok: true,
      courseId,
      deletedAssetId: Number(assetId),
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Failed to delete course file.' }, status);
  }
}

export async function handleCourseFilesDownload(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const cfg = requireConfiguredPrivateStorage();
    const url = new URL(req.url, 'http://localhost');

    let courseId = (url.searchParams.get('courseId') || '').trim();
    let assetId = (url.searchParams.get('assetId') || '').trim();
    const mode = (url.searchParams.get('mode') || 'signed').trim().toLowerCase();
    const disposition = url.searchParams.get('disposition') === 'inline' ? 'inline' : 'attachment';

    if ((!courseId || !assetId) && req.method === 'POST') {
      try {
        const body = (await req.json()) as { courseId?: string; assetId?: string | number };
        if (!courseId && body.courseId) courseId = String(body.courseId).trim();
        if (!assetId && body.assetId !== undefined) assetId = String(body.assetId).trim();
      } catch {
        // Ignore empty body
      }
    }

    if (!SAFE_ID_RE.test(courseId) || !SAFE_ASSET_ID_RE.test(assetId)) {
      throw new HttpError(400, 'Invalid courseId or assetId.');
    }

    const access = await checkCourseAccess(courseId, caller);
    const releases = await fetchCourseReleases(cfg, courseId);
    if (releases.length === 0) {
      throw new HttpError(404, 'Course release archive not found.');
    }

    const releaseCreatorUid = releases.map((r) => parseReleaseCreatorUid(r.body)).find(Boolean) || '';
    let authorized = access.isSkillDemo
      ? access.canDownload
      : access.courseExists
      ? access.canDownload
      : access.isAdmin || (releaseCreatorUid !== '' && releaseCreatorUid === caller.uid);

    if (!authorized && !access.isSkillDemo && disposition === 'inline') {
      authorized = await isAssetFreePreviewOnCourse(courseId, assetId, caller.idToken);
    }

    if (!authorized) {
      throw new HttpError(
        403,
        access.isSkillDemo
          ? 'Only the applicant or a SkillSwap moderator can stream this skill verification video.'
          : 'Purchase and enrollment in this course is required before downloading course files.'
      );
    }

    let targetAsset: GithubReleaseAsset | undefined;
    for (const rel of releases) {
      const match = (rel.assets || []).find((a) => String(a.id) === String(assetId));
      if (match) {
        targetAsset = match;
        break;
      }
    }
    if (!targetAsset) {
      throw new HttpError(404, 'Requested course file was not found in this course.');
    }

    const displayName = stripUniquePrefix(targetAsset.name);
    const contentType = targetAsset.content_type || inferMimeType(displayName);
    const assetApiUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
      cfg.privateCourseRepo
    )}/releases/assets/${encodeURIComponent(assetId)}`;

    const upstream = await fetch(assetApiUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'SkillSwap-Course-Storage',
      },
    });

    const signedLocation = upstream.headers.get('location');

    if (mode === 'signed' && signedLocation) {
      return jsonResponse(req, {
        ok: true,
        downloadUrl: signedLocation,
        filename: displayName,
        contentType,
        size: targetAsset.size,
      });
    }

    const finalStreamRes = signedLocation
      ? await fetch(signedLocation, { method: 'GET' })
      : upstream;

    if (!finalStreamRes.ok || !finalStreamRes.body) {
      throw new HttpError(502, 'Unable to stream course file from private storage.');
    }

    const respHeaders = buildCorsHeaders(req);
    respHeaders.set('Content-Type', contentType);
    respHeaders.set(
      'Content-Disposition',
      `${disposition}; filename="${displayName.replace(/"/g, '')}"`
    );
    respHeaders.set('Cache-Control', 'private, no-store');
    const len = finalStreamRes.headers.get('content-length');
    if (len) respHeaders.set('Content-Length', len);

    return new Response(finalStreamRes.body, {
      status: 200,
      headers: respHeaders,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Download authorization failed.' }, status);
  }
}

export async function handleSkillDemoUpload(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }
  return jsonResponse(
    req,
    {
      error: 'Demo videos must be uploaded directly to the video server. Please refresh and try again.',
    },
    410
  );
}

export async function handleLegacySkillDemoUploadDisabled(req: Request): Promise<Response> {
  try {
    const caller = await verifyCaller(req);
    const cfg = requireConfiguredPrivateStorage();
    const { filename, contentType, bytes } = await extractUploadedFileFromRequest(req, false);

    if (bytes.length === 0) {
      throw new HttpError(400, 'Skill demo video payload is empty.');
    }
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      throw new HttpError(
        400,
        'Skill demo must be a video file (MP4, WebM, MOV, M4V, or MKV).'
      );
    }

    const courseId = `skill_demo_${caller.uid}`;
    const releaseTitleBase = `SkillSwapper Demo · ${caller.uid.slice(0, 12)}`;
    const baseTag = `${cfg.releaseTagPrefix}${courseId}`;
    const activeRelease = await ensureActiveCourseReleaseForUpload(
      cfg,
      courseId,
      caller.uid,
      releaseTitleBase
    );

    const { asset: uploaded, release: finalRelease } = await uploadAssetToReleaseWithRollover({
      cfg,
      repoName: cfg.privateCourseRepo,
      baseTag,
      releaseTitleBase,
      releaseBody: {
        courseId,
        creatorId: caller.uid,
        kind: 'skill_demo',
        managedBy: 'skillswap',
      },
      initialRelease: activeRelease,
      filename,
      contentType: inferMimeType(filename, contentType),
      bytes,
    });

    return jsonResponse(req, {
      ok: true,
      courseId,
      repo: cfg.privateCourseRepo,
      releaseTag: finalRelease.tag_name,
      file: mapAssetSummary(uploaded, finalRelease.tag_name, courseId),
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Skill demo video upload failed.' },
      status
    );
  }
}

export async function handleCourseThumbnailUpload(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const cfg = requireConfiguredThumbnailsStorage();
    const {
      courseId,
      publicKind,
      certificateCode,
      filename,
      contentType,
      bytes,
    } = await extractUploadedFileFromRequest(req, false);

    const kind = publicKind === 'certificate' || publicKind === 'avatar' ? publicKind : 'thumbnail';

    if (bytes.length === 0) {
      throw new HttpError(400, 'Public image payload is empty.');
    }
    if (bytes.length > 10 * 1024 * 1024) {
      throw new HttpError(400, 'Public image must be 10 MB or smaller.');
    }
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_THUMBNAIL_EXTENSIONS.has(ext)) {
      throw new HttpError(400, 'Public images must be PNG, JPG, or WEBP files.');
    }

    let baseTag = 'skillswap-thumbnails';
    let releaseTitleBase = 'SkillSwap Course Thumbnails';
    let exactPrefix = `${SAFE_ID_RE.test(courseId) ? courseId : 'course'}_${Date.now()}_${crypto
      .randomBytes(3)
      .toString('hex')}_`;
    let uploadFilename = filename;

    if (kind === 'certificate') {
      if (!SAFE_CERT_CODE_RE.test(certificateCode)) {
        throw new HttpError(400, 'Invalid or missing certificateCode.');
      }
      const certDoc = await readFirestoreDoc(`certificates/${certificateCode}`, caller.idToken);
      if (!certDoc) {
        throw new HttpError(404, 'Certificate record not found.');
      }
      const certCourseId = String(certDoc.courseId || '');
      const certOwnerUid = String(certDoc.userId || '');
      const isOwnerRank = caller.emailVerified && caller.email === OWNER_EMAIL;
      const adminDoc = isOwnerRank ? null : await readFirestoreDoc(`admins/${caller.uid}`, caller.idToken);
      const isAdmin = isOwnerRank || Boolean(adminDoc);
      let isCourseCreator = false;
      if (!isAdmin && caller.uid !== certOwnerUid && SAFE_ID_RE.test(certCourseId)) {
        const access = await checkCourseAccess(certCourseId, caller);
        isCourseCreator = access.isCourseCreator;
      }
      if (!isAdmin && !isCourseCreator && caller.uid !== certOwnerUid) {
        throw new HttpError(403, 'You do not have permission to archive this certificate image.');
      }

      baseTag = 'skillswap-certificates';
      releaseTitleBase = 'SkillSwap Certificate Images';
      exactPrefix = '';
      uploadFilename = `cert_${certificateCode}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}${ext}`;
    } else if (kind === 'avatar') {
      baseTag = 'skillswap-avatars';
      releaseTitleBase = 'SkillSwap Member Avatars';
      const safeUid = caller.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'member';
      exactPrefix = `avatar_${safeUid}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}_`;
    }

    const activeRelease = await ensureActiveRolloverReleaseInRepo({
      cfg,
      repoName: cfg.thumbnailsRepo,
      baseTag,
      releaseTitleBase,
      releaseBody: {
        kind,
        visibility: 'public',
        managedBy: 'skillswap',
        maxAssetsPerRelease: MAX_GITHUB_RELEASE_ASSETS,
      },
    });

    const { asset: uploaded, release: finalRelease } = await uploadAssetToReleaseWithRollover({
      cfg,
      repoName: cfg.thumbnailsRepo,
      baseTag,
      releaseTitleBase,
      releaseBody: {
        kind,
        visibility: 'public',
        managedBy: 'skillswap',
        maxAssetsPerRelease: MAX_GITHUB_RELEASE_ASSETS,
      },
      initialRelease: activeRelease,
      filename: uploadFilename,
      contentType: inferMimeType(uploadFilename, contentType),
      bytes,
      exactPrefix,
    });

    const assetUrl =
      uploaded.browser_download_url ||
      `https://github.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
        cfg.thumbnailsRepo
      )}/releases/download/${encodeURIComponent(finalRelease.tag_name)}/${encodeURIComponent(
        uploaded.name
      )}`;

    return jsonResponse(req, {
      ok: true,
      url: assetUrl,
      assetId: uploaded.id,
      filename: uploaded.name,
      repo: cfg.thumbnailsRepo,
      releaseTag: finalRelease.tag_name,
      publicKind: kind,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Public image upload failed.' }, status);
  }
}

// -----------------------------------------------------------------------------
// Certificate Verification & Sync (Supabase RPC for Reads, Edge Function for Writes)
// -----------------------------------------------------------------------------
const SAFE_CERT_CODE_RE = /^[a-zA-Z0-9_-]{6,64}$/;

interface SupabaseCertificateRow {
  certificate_code: string;
  course_id: string;
  student_name: string;
  course_title: string;
  course_category: string;
  creator_id: string;
  creator_name: string;
  template_id: string;
  template_name: string;
  layout_style: string;
  title: string;
  subtitle: string;
  body_text: string;
  issuer_name: string;
  issuer_title: string;
  accent_color: string;
  secondary_color: string;
  show_seal: boolean;
  show_border: boolean;
  completion_date: string;
  revoked: boolean;
  verify_url: string;
  synced_at: string;
}

function mapSupabaseCertificateRow(row: SupabaseCertificateRow) {
  return {
    id: row.certificate_code,
    certificateCode: row.certificate_code,
    userId: '',
    studentName: row.student_name,
    courseId: row.course_id,
    courseTitle: row.course_title,
    courseCategory: row.course_category,
    ...(row.creator_id ? { creatorId: row.creator_id } : {}),
    creatorName: row.creator_name,
    templateId: row.template_id,
    templateName: row.template_name,
    layoutStyle: row.layout_style || 'classic-editorial',
    title: row.title || 'Certificate of Completion',
    subtitle: row.subtitle || '',
    bodyText: row.body_text || '',
    issuerName: row.issuer_name || 'SkillSwap Academy',
    issuerTitle: row.issuer_title || '',
    accentColor: row.accent_color || '#8C6239',
    secondaryColor: row.secondary_color || '#231B15',
    showSeal: Boolean(row.show_seal),
    showBorder: Boolean(row.show_border),
    completionDate: row.completion_date || '',
    revoked: Boolean(row.revoked),
    verifyUrl: row.verify_url || `https://skillswap.is-a.dev/verify/${encodeURIComponent(row.certificate_code)}`,
    issuedAt: row.synced_at || null,
    updatedAt: row.synced_at || null,
  };
}

export async function handleCertificateReleaseSync(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const supaCfg = resolveSupabaseServerConfig();

    // Public GET ?code=<CERT_ID> reads certificate via Supabase RPC `get_certificate_by_code`
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      const code = (url.searchParams.get('code') || '').trim();

      if (code) {
        if (!SAFE_CERT_CODE_RE.test(code)) {
          throw new HttpError(400, 'Invalid certificate ID format.');
        }
        if (!supaCfg.url || (!supaCfg.anonKey && !supaCfg.serviceRoleKey)) {
          return jsonResponse(req, {
            ok: true,
            found: false,
            configured: false,
            certificate: null,
          });
        }
        const rpcRes = await callServerSupabaseRpc<SupabaseCertificateRow[]>('get_certificate_by_code', {
          p_code: code,
        });
        if (!rpcRes.ok) {
          throw new HttpError(502, rpcRes.error || 'Supabase certificate lookup failed.');
        }
        const row = Array.isArray(rpcRes.data) ? rpcRes.data[0] : null;
        return jsonResponse(req, {
          ok: true,
          configured: true,
          found: Boolean(row),
          source: 'supabase-rpc',
          certificate: row ? mapSupabaseCertificateRow(row) : null,
        });
      }

      await verifyCaller(req);
      return jsonResponse(req, {
        ok: true,
        configured: Boolean(supaCfg.url && (supaCfg.anonKey || supaCfg.serviceRoleKey)),
        mode: 'supabase-rpc-edge',
      });
    }

    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

    const caller = await verifyCaller(req);
    const body = (await req.json()) as {
      certificate?: Record<string, unknown>;
      oldCertificateCode?: string;
    };
    const inputCert = body?.certificate || {};
    const certificateCode = String(inputCert.certificateCode || inputCert.id || '').trim();
    const oldCertificateCode = String(body?.oldCertificateCode || '').trim();

    if (!SAFE_CERT_CODE_RE.test(certificateCode)) {
      throw new HttpError(400, 'Invalid certificateCode format.');
    }
    if (oldCertificateCode && !SAFE_CERT_CODE_RE.test(oldCertificateCode)) {
      throw new HttpError(400, 'Invalid oldCertificateCode format.');
    }

    const certDoc = await readFirestoreDoc(`certificates/${certificateCode}`, caller.idToken);
    if (!certDoc) {
      throw new HttpError(404, 'Certificate record not found in Firestore.');
    }

    const courseId = String(certDoc.courseId || '');
    const certOwnerUid = String(certDoc.userId || '');
    if (!SAFE_ID_RE.test(courseId) || !SAFE_ID_RE.test(certOwnerUid)) {
      throw new HttpError(400, 'Stored certificate has invalid courseId or userId.');
    }

    const access = await checkCourseAccess(courseId, caller);
    if (!access.isAdmin && !access.isCourseCreator && caller.uid !== certOwnerUid) {
      throw new HttpError(403, 'You do not have permission to sync this certificate.');
    }

    const safePayload = {
      id: certificateCode,
      certificateCode,
      userId: certOwnerUid,
      studentName: String(certDoc.studentName || ''),
      courseId,
      courseTitle: String(certDoc.courseTitle || ''),
      courseCategory: String(certDoc.courseCategory || ''),
      ...(typeof certDoc.creatorId === 'string' && certDoc.creatorId ? { creatorId: certDoc.creatorId } : {}),
      creatorName: String(certDoc.creatorName || ''),
      templateId: String(certDoc.templateId || ''),
      templateName: String(certDoc.templateName || ''),
      layoutStyle: String(certDoc.layoutStyle || 'classic-editorial'),
      title: String(certDoc.title || ''),
      subtitle: String(certDoc.subtitle || ''),
      bodyText: String(certDoc.bodyText || ''),
      issuerName: String(certDoc.issuerName || ''),
      issuerTitle: String(certDoc.issuerTitle || ''),
      accentColor: String(certDoc.accentColor || '#8C6239'),
      secondaryColor: String(certDoc.secondaryColor || '#231B15'),
      showSeal: Boolean(certDoc.showSeal),
      showBorder: Boolean(certDoc.showBorder),
      completionDate: String(certDoc.completionDate || ''),
      revoked: Boolean(certDoc.revoked),
      verifyUrl: `https://skillswap.is-a.dev/verify/${encodeURIComponent(certificateCode)}`,
      syncedAt: new Date().toISOString(),
    };

    const edgeRes = await callServerSupabaseEdgeFunction<{
      ok?: boolean;
      synced?: boolean;
      verifyUrl?: string;
    }>(
      {
        action: 'upsert_certificate',
        certificate: safePayload,
        ...(oldCertificateCode && oldCertificateCode !== certificateCode ? { oldCertificateCode } : {}),
      },
      caller.idToken
    );

    if (edgeRes.skipped) {
      return jsonResponse(req, {
        ok: true,
        synced: false,
        skipped: true,
        reason: edgeRes.error,
      });
    }
    if (!edgeRes.ok) {
      throw new HttpError(502, edgeRes.error || 'Failed to sync certificate to Supabase Edge Function.');
    }

    return jsonResponse(req, {
      ok: true,
      synced: true,
      storage: 'supabase',
      certificateCode,
      verifyUrl: edgeRes.data?.verifyUrl || safePayload.verifyUrl,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Failed to sync certificate with Supabase.' },
      status
    );
  }
}

// -----------------------------------------------------------------------------
// Suspended Users Sync & Check (Supabase RPC for Reads, Edge Function for Writes)
// -----------------------------------------------------------------------------
export async function syncSuspendedUsersArchiveOnServer(params: {
  actorUid: string;
  actorLabel: string;
  idToken: string;
  req?: Request;
  overrideRecords?: Array<Record<string, unknown>>;
}): Promise<{
  ok: boolean;
  synced: boolean;
  skipped?: boolean;
  reason?: string;
  count: number;
  storage?: string;
}> {
  let records = params.overrideRecords;
  if (!records) {
    const usersDocs = await listFirestoreCollection('users', params.idToken, 500);
    records = usersDocs
      .filter((u) => String(u.status || '').toLowerCase() === 'suspended')
      .map((u) => ({
        uid: String(u.uid || u._id || ''),
        email: String(u.email || ''),
        displayName: String(u.displayName || 'Member'),
        role: String(u.role || 'member'),
        status: 'suspended',
        updatedAt: typeof u.updatedAt === 'string' ? u.updatedAt : new Date().toISOString(),
      }));
  }

  const archive = buildSuspendedUsersArchive(records, params.actorLabel || params.actorUid);

  const edgeRes = await callServerSupabaseEdgeFunction<{
    ok?: boolean;
    synced?: boolean;
    count?: number;
  }>(
    {
      action: 'sync_suspended_users',
      suspendedUsers: archive.suspendedUsers,
      updatedBy: params.actorLabel || params.actorUid,
    },
    params.idToken
  );

  if (edgeRes.skipped) {
    return {
      ok: true,
      synced: false,
      skipped: true,
      reason: edgeRes.error,
      count: archive.count,
    };
  }
  if (!edgeRes.ok) {
    throw new HttpError(502, edgeRes.error || 'Failed to sync suspended users via Supabase Edge Function.');
  }

  return {
    ok: true,
    synced: true,
    count: edgeRes.data?.count ?? archive.count,
    storage: 'supabase',
  };
}

export async function handleSuspendedUsers(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    if (req.method === 'GET') {
      const caller = await verifyCaller(req, { allowSuspended: true });
      const isSuspended = await isCallerSuspendedOnServer(caller, { skipCache: true, req });

      if (isSuspended) {
        return jsonResponse(req, {
          ok: true,
          isSuspended: true,
        });
      }

      const isOwnerRank = caller.emailVerified && caller.email === OWNER_EMAIL;
      const adminDoc = isOwnerRank ? null : await readFirestoreDoc(`admins/${caller.uid}`, caller.idToken);
      const isAdmin = isOwnerRank || Boolean(adminDoc);

      if (!isAdmin) {
        return jsonResponse(req, {
          ok: true,
          isSuspended: false,
        });
      }

      const supaCfg = resolveSupabaseServerConfig();
      if (!supaCfg.url || !supaCfg.serviceRoleKey) {
        return jsonResponse(req, {
          ok: true,
          isSuspended: false,
          configured: false,
          storage: 'supabase',
          count: 0,
          suspendedUsers: [],
        });
      }

      const listRpc = await callServerSupabaseRpc<
        Array<{
          uid: string;
          email: string;
          display_name: string;
          role: string;
          status: string;
          updated_at: string;
        }>
      >('list_suspended_users', {}, { useServiceRole: true });

      const rows = listRpc.ok && Array.isArray(listRpc.data) ? listRpc.data : [];
      const mapped = rows.map((r) => ({
        uid: r.uid,
        email: r.email,
        displayName: r.display_name,
        role: r.role,
        status: r.status,
        updatedAt: r.updated_at,
      }));

      return jsonResponse(req, {
        ok: true,
        isSuspended: false,
        configured: true,
        storage: 'supabase',
        count: mapped.length,
        suspendedUsers: mapped,
      });
    }

    if (req.method === 'POST') {
      const caller = await verifyCaller(req);
      const isOwnerRank = caller.emailVerified && caller.email === OWNER_EMAIL;
      const adminDoc = isOwnerRank ? null : await readFirestoreDoc(`admins/${caller.uid}`, caller.idToken);
      if (!isOwnerRank && !adminDoc) {
        throw new HttpError(403, 'Administrator privileges required to sync suspended users list.');
      }

      let bodyRecords: Array<Record<string, unknown>> | undefined;
      try {
        const body = (await req.json()) as { suspendedUsers?: Array<Record<string, unknown>> };
        if (Array.isArray(body?.suspendedUsers)) {
          bodyRecords = body.suspendedUsers;
        }
      } catch {
        // Empty body reads directly from Firestore /users
      }

      const result = await syncSuspendedUsersArchiveOnServer({
        actorUid: caller.uid,
        actorLabel: caller.email || caller.uid,
        idToken: caller.idToken,
        req,
        overrideRecords: bodyRecords,
      });
      return jsonResponse(req, result);
    }

    throw new HttpError(405, 'Method not allowed.');
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Failed to process suspended users request.' },
      status
    );
  }
}
