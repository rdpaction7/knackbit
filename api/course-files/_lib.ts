import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import {
  SUSPENDED_USERS_ASSET_NAME,
  SUSPENDED_USERS_RELEASE_NAME,
  SUSPENDED_USERS_RELEASE_TAG,
  buildSuspendedUsersArchive,
  isUserInSuspendedArchive,
  parseSuspendedUsersArchive,
  type SuspendedUsersArchive,
} from '../../src/lib/suspendedUsers.ts';

const OWNER_EMAIL = 'tanishqlalwani202@gmail.com';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_REPO_PART_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const SAFE_ASSET_ID_RE = /^[0-9]{1,20}$/;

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

function getAdminServices() {
  let hasCreds = false;
  if (getApps().length === 0) {
    const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
    if (saRaw && saRaw.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(saRaw);
        initializeApp({
          credential: cert(parsed),
          projectId: FIREBASE_APPLET_CONFIG.projectId,
        });
        hasCreds = true;
      } catch {
        initializeApp({ projectId: FIREBASE_APPLET_CONFIG.projectId });
      }
    } else {
      initializeApp({ projectId: FIREBASE_APPLET_CONFIG.projectId });
    }
  } else {
    hasCreds = Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim().startsWith('{'));
  }

  const app = getApp();
  const auth = getAuth(app);
  const db = hasCreds ? getAdminFirestore(app, FIREBASE_APPLET_CONFIG.firestoreDatabaseId) : null;
  return { auth, db };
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
  githubPatPlaceholder?: string;
  firebaseProjectId?: string;
  firestoreDatabaseId?: string;
  legacyUsername?: string;
  legacyRepoId?: string;
  legacyPatToken?: string;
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
      const blockMatch = src.match(/KNACKBIT_PRIVATE_COURSE_PLACEHOLDERS\s*=\s*\{([\s\S]*?)\}/);
      const legacyMatch = src.match(/SKILLSWAP_CONFIG_PLACEHOLDERS\s*=\s*\{([\s\S]*?)\}/);
      const block = blockMatch ? blockMatch[1] : '';
      const legacyBlock = legacyMatch ? legacyMatch[1] : '';

      const owner = block.match(/githubOwner:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const thumbs = block.match(/thumbnailsRepo:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const thumbsBranch = block.match(/thumbnailsBranch:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const thumbsFolder = block.match(/thumbnailsFolder:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const priv = block.match(/privateCourseRepo:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const prefix = block.match(/releaseTagPrefix:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const privPat = block.match(/githubPatPlaceholder:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const fbProj = block.match(/firebaseProjectId:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const fsDb = block.match(/firestoreDatabaseId:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const legacyUsername = legacyBlock.match(/githubUsername:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const legacyRepoId = legacyBlock.match(/githubRepoId:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      const legacyPatToken = legacyBlock.match(/githubPatToken:\s*['"]([^'"]+)['"]/)?.[1]?.trim();
      return {
        githubOwner: owner,
        thumbnailsRepo: thumbs,
        thumbnailsBranch: thumbsBranch,
        thumbnailsFolder: thumbsFolder,
        privateCourseRepo: priv,
        releaseTagPrefix: prefix,
        githubPatPlaceholder: privPat,
        firebaseProjectId: fbProj,
        firestoreDatabaseId: fsDb,
        legacyUsername,
        legacyRepoId,
        legacyPatToken,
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
  const token = cleanConfigVal(process.env.GITHUB_TOKEN) || cleanConfigVal(process.env.GITHUB_PAT_TOKEN);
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
    cleanConfigVal(fromApp.privateCourseRepo);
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

interface ServerCertificateReleaseConfig {
  token: string;
  owner: string;
  certificateRepo: string;
  releaseTag: string;
  releaseName: string;
}

function readAppTsxCertificatePlaceholders(): {
  githubOwner?: string;
  certificateRepo?: string;
  releaseTag?: string;
  releaseName?: string;
  githubPatPlaceholder?: string;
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
      const certMatch = src.match(/KNACKBIT_CERTIFICATE_PLACEHOLDERS\s*=\s*\{([\s\S]*?)\}/);
      const block = certMatch ? certMatch[1] : '';
      if (!block) continue;
      return {
        githubOwner: block.match(/githubOwner:\s*['"]([^'"]+)['"]/)?.[1]?.trim(),
        certificateRepo: block.match(/certificateRepo:\s*['"]([^'"]+)['"]/)?.[1]?.trim(),
        releaseTag: block.match(/releaseTag:\s*['"]([^'"]+)['"]/)?.[1]?.trim(),
        releaseName: block.match(/releaseName:\s*['"]([^'"]+)['"]/)?.[1]?.trim(),
        githubPatPlaceholder: block.match(/githubPatPlaceholder:\s*['"]([^'"]+)['"]/)?.[1]?.trim(),
      };
    } catch {
      // Ignore read errors
    }
  }
  return {};
}

function resolveCertificateReleaseSettings(req?: Request): ServerCertificateReleaseConfig {
  const fromAppPriv = readAppTsxPrivatePlaceholders();
  const fromAppCert = readAppTsxCertificatePlaceholders();
  const headerPat = req ? cleanConfigVal(req.headers.get('x-github-pat') || '') : '';
  const token =
    cleanConfigVal(process.env.GITHUB_TOKEN) ||
    cleanConfigVal(process.env.GITHUB_PAT_TOKEN) ||
    cleanConfigVal(fromAppCert.githubPatPlaceholder) ||
    headerPat;
  const owner =
    cleanConfigVal(process.env.GITHUB_CERTIFICATE_OWNER) ||
    cleanConfigVal(process.env.GITHUB_OWNER) ||
    cleanConfigVal(fromAppCert.githubOwner) ||
    cleanConfigVal(fromAppPriv.githubOwner) ||
    cleanConfigVal(fromAppPriv.legacyUsername) ||
    'rdpaction7';
  const certificateRepo =
    cleanConfigVal(process.env.GITHUB_CERTIFICATE_REPO) ||
    cleanConfigVal(fromAppCert.certificateRepo) ||
    cleanConfigVal(fromAppPriv.thumbnailsRepo) ||
    cleanConfigVal(fromAppPriv.privateCourseRepo) ||
    'Skillswpa';
  const rawTag =
    cleanConfigVal(process.env.GITHUB_CERTIFICATE_RELEASE_TAG) ||
    cleanConfigVal(fromAppCert.releaseTag) ||
    'knackbit-certificates';
  const releaseTag = rawTag.replace(/[^a-zA-Z0-9._-]/g, '-').slice(0, 80) || 'knackbit-certificates';
  const releaseName =
    cleanConfigVal(fromAppCert.releaseName) || 'KnackBit Verified Certificates';

  return {
    token,
    owner,
    certificateRepo,
    releaseTag,
    releaseName,
  };
}

interface ServerSuspendedUsersConfig {
  token: string;
  owner: string;
  candidateRepos: string[];
  releaseTag: string;
  releaseName: string;
}

function resolveSuspendedUsersSettings(req?: Request): ServerSuspendedUsersConfig {
  const fromAppPriv = readAppTsxPrivatePlaceholders();
  const fromAppCert = readAppTsxCertificatePlaceholders();
  const headerPat = req ? cleanConfigVal(req.headers.get('x-github-pat') || '') : '';
  const token =
    cleanConfigVal(process.env.GITHUB_TOKEN) ||
    cleanConfigVal(process.env.GITHUB_PAT_TOKEN) ||
    cleanConfigVal(fromAppPriv.githubPatPlaceholder) ||
    cleanConfigVal(fromAppPriv.legacyPatToken) ||
    cleanConfigVal(fromAppCert.githubPatPlaceholder) ||
    headerPat;
  const owner =
    cleanConfigVal(process.env.GITHUB_OWNER) ||
    cleanConfigVal(process.env.GITHUB_USERNAME) ||
    cleanConfigVal(fromAppPriv.githubOwner) ||
    cleanConfigVal(fromAppPriv.legacyUsername) ||
    'rdpaction7';

  const rawCandidates = [
    cleanConfigVal(process.env.GITHUB_PRIVATE_COURSE_REPO),
    cleanConfigVal(process.env.GITHUB_PRIVATE_REPO),
    cleanConfigVal(fromAppPriv.privateCourseRepo),
    cleanConfigVal(process.env.GITHUB_THUMBNAILS_REPO),
    cleanConfigVal(process.env.GITHUB_REPO_ID),
    cleanConfigVal(fromAppPriv.thumbnailsRepo),
    cleanConfigVal(fromAppPriv.legacyRepoId),
    'Skillswpa',
  ].filter((repo) => repo && SAFE_REPO_PART_RE.test(repo));

  const candidateRepos = Array.from(new Set(rawCandidates));

  return {
    token,
    owner,
    candidateRepos,
    releaseTag: SUSPENDED_USERS_RELEASE_TAG,
    releaseName: SUSPENDED_USERS_RELEASE_NAME,
  };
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
    'Authorization, Content-Type, x-file-name, x-course-id, x-asset-id, x-course-title, x-github-pat'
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

async function verifyCaller(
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

  const { auth } = getAdminServices();
  let caller: VerifiedCaller;
  try {
    const decoded = await auth.verifyIdToken(idToken);
    caller = {
      uid: decoded.uid,
      email: (decoded.email || '').toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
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

class HttpError extends Error {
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

async function readFirestoreDoc(docPath: string, idToken: string): Promise<Record<string, unknown> | null> {
  const { db } = getAdminServices();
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
  const { db } = getAdminServices();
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

const SUSPENDED_ARCHIVE_CACHE_TTL_MS = 30_000;
let cachedSuspendedArchive: {
  archive: SuspendedUsersArchive | null;
  repo: string | null;
  fetchedAt: number;
} = {
  archive: null,
  repo: null,
  fetchedAt: 0,
};

function invalidateSuspendedArchiveCache(nextArchive?: SuspendedUsersArchive | null, repo?: string | null): void {
  if (nextArchive !== undefined) {
    cachedSuspendedArchive = {
      archive: nextArchive,
      repo: repo || null,
      fetchedAt: Date.now(),
    };
  } else {
    cachedSuspendedArchive = {
      archive: null,
      repo: null,
      fetchedAt: 0,
    };
  }
}

async function readSuspendedArchiveFromGithub(
  cfg: ServerSuspendedUsersConfig,
  skipCache = false
): Promise<{ archive: SuspendedUsersArchive | null; repo: string | null }> {
  if (!skipCache && Date.now() - cachedSuspendedArchive.fetchedAt < SUSPENDED_ARCHIVE_CACHE_TTL_MS) {
    return {
      archive: cachedSuspendedArchive.archive,
      repo: cachedSuspendedArchive.repo,
    };
  }

  if (!cfg.token || !SAFE_REPO_PART_RE.test(cfg.owner) || cfg.candidateRepos.length === 0) {
    cachedSuspendedArchive = { archive: null, repo: null, fetchedAt: Date.now() };
    return { archive: null, repo: null };
  }

  for (const repo of cfg.candidateRepos) {
    try {
      const releaseRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
          repo
        )}/releases/tags/${encodeURIComponent(cfg.releaseTag)}`,
        { headers: ghHeaders(cfg.token) }
      );
      if (!releaseRes.ok) {
        continue;
      }
      const release = (await releaseRes.json()) as GithubRelease;
      const asset = (release.assets || []).find((a) => a.name === SUSPENDED_USERS_ASSET_NAME);
      if (!asset) {
        cachedSuspendedArchive = { archive: null, repo, fetchedAt: Date.now() };
        return { archive: null, repo };
      }

      const assetRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
          repo
        )}/releases/assets/${encodeURIComponent(String(asset.id))}`,
        {
          headers: {
            Authorization: `Bearer ${cfg.token}`,
            Accept: 'application/octet-stream',
            'User-Agent': 'KnackBit-Suspended-Users',
          },
        }
      );
      if (!assetRes.ok) continue;
      const txt = await assetRes.text();
      const parsed = parseSuspendedUsersArchive(txt);
      cachedSuspendedArchive = { archive: parsed, repo, fetchedAt: Date.now() };
      return { archive: parsed, repo };
    } catch {
      // Try next candidate repo
    }
  }

  cachedSuspendedArchive = { archive: null, repo: null, fetchedAt: Date.now() };
  return { archive: null, repo: null };
}

export async function isCallerSuspendedOnServer(
  caller: { uid: string; email: string; emailVerified: boolean; idToken: string },
  options?: { skipCache?: boolean; req?: Request }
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
    // Continue to GitHub Release list check
  }

  try {
    const cfg = resolveSuspendedUsersSettings(options?.req);
    const { archive } = await readSuspendedArchiveFromGithub(cfg, Boolean(options?.skipCache));
    if (isUserInSuspendedArchive(archive, { uid: caller.uid, email: caller.email })) {
      return true;
    }
  } catch {
    // Fail open on external network lookup only after Firestore check passed
  }

  return false;
}

interface CourseAuthContext {
  courseExists: boolean;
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

async function checkCourseAccess(courseId: string, caller: VerifiedCaller): Promise<CourseAuthContext> {
  if (!SAFE_ID_RE.test(courseId)) {
    throw new HttpError(400, 'Invalid courseId format.');
  }

  const isOwnerRank = caller.emailVerified && caller.email === OWNER_EMAIL;
  const adminDoc = isOwnerRank ? null : await readFirestoreDoc(`admins/${caller.uid}`, caller.idToken);
  const isAdmin = isOwnerRank || Boolean(adminDoc);

  const courseDoc = await readFirestoreDoc(`courses/${courseId}`, caller.idToken);
  if (!courseDoc) {
    return {
      courseExists: false,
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
// GitHub Release Operations (Private Repo for Course Files, Skillswpa for Thumbnails)
// -----------------------------------------------------------------------------
interface GithubReleaseAsset {
  id: number;
  name: string;
  size: number;
  content_type: string;
  created_at: string;
  updated_at: string;
}

interface GithubRelease {
  id: number;
  tag_name: string;
  name: string;
  body?: string;
  html_url?: string;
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
}

function ghHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'KnackBit-Course-Storage',
    ...extra,
  };
}

function requireConfiguredPrivateStorage(): ServerGithubRepoConfig {
  const cfg = resolveGithubRepoSettings();
  if (!cfg.token) {
    throw new HttpError(
      503,
      'Server GITHUB_TOKEN environment variable is not configured in Vercel.'
    );
  }
  if (!cfg.privateCourseRepo) {
    throw new HttpError(
      503,
      'Private course repository is not configured. Set GITHUB_PRIVATE_COURSE_REPO in Vercel or KNACKBIT_PRIVATE_COURSE_PLACEHOLDERS.privateCourseRepo in App.tsx.'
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
      'Server GITHUB_TOKEN environment variable is not configured in Vercel.'
    );
  }
  if (!SAFE_REPO_PART_RE.test(cfg.owner) || !SAFE_REPO_PART_RE.test(cfg.thumbnailsRepo)) {
    throw new HttpError(500, 'Invalid thumbnails repository configuration.');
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

async function fetchCourseRelease(
  cfg: ServerGithubRepoConfig,
  courseId: string
): Promise<GithubRelease | null> {
  const tag = `${cfg.releaseTagPrefix}${courseId}`;
  const url = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.privateCourseRepo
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

async function ensureCourseRelease(
  cfg: ServerGithubRepoConfig,
  courseId: string,
  creatorUid: string,
  courseTitle: string
): Promise<GithubRelease> {
  const existing = await fetchCourseRelease(cfg, courseId);
  if (existing) return existing;

  const tag = `${cfg.releaseTagPrefix}${courseId}`;
  const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.privateCourseRepo
  )}/releases`;

  const payload = {
    tag_name: tag,
    name: courseTitle ? `Course Vault · ${courseTitle.slice(0, 80)}` : `Course Vault · ${courseId}`,
    body: JSON.stringify({ courseId, creatorId: creatorUid, managedBy: 'knackbit' }),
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
        cfg.privateCourseRepo
      )}/contents/README.md`,
      {
        method: 'PUT',
        headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: 'Initialize KnackBit Private Course Vault',
          content: Buffer.from('# KnackBit Private Course Vault\n').toString('base64'),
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
      `Private repository "${cfg.owner}/${cfg.privateCourseRepo}" was not found or PAT lacks access.`
    );
  }

  if (!res.ok) {
    // Handle concurrent creation race
    if (res.status === 422) {
      const retryExisting = await fetchCourseRelease(cfg, courseId);
      if (retryExisting) return retryExisting;
    }
    const errTxt = await res.text();
    throw new HttpError(502, `Could not create course release (${res.status}): ${errTxt.slice(0, 200)}`);
  }

  return (await res.json()) as GithubRelease;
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

function mapAssetSummary(asset: GithubReleaseAsset, releaseTag: string): CoursePrivateFileSummary {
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
  };
}

async function extractUploadedFileFromRequest(
  req: Request,
  requiredCourseId = true
): Promise<{
  courseId: string;
  assetId: string;
  courseTitle: string;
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
      filename: sanitizeCourseFilename(rawName),
      contentType: fileEntry.type || inferMimeType(rawName),
      bytes,
    };
  }

  const courseId = (req.headers.get('x-course-id') || url.searchParams.get('courseId') || '').trim();
  const assetId = (req.headers.get('x-asset-id') || url.searchParams.get('assetId') || '').trim();
  const courseTitle = decodeHeaderString(req.headers.get('x-course-title') || '');
  const rawName = decodeHeaderString(req.headers.get('x-file-name') || url.searchParams.get('filename') || 'course_file.bin');
  const bytes = Buffer.from(await req.arrayBuffer());

  if (requiredCourseId && !SAFE_ID_RE.test(courseId)) {
    throw new HttpError(400, 'Invalid or missing courseId.');
  }

  return {
    courseId,
    assetId,
    courseTitle,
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
  bytes: Buffer
): Promise<GithubReleaseAsset> {
  const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
  const prefix = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}__`;
  const assetName = `${prefix}${filename}`.slice(0, 220);

  const res = await fetch(`${uploadBase}?name=${encodeURIComponent(assetName)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': inferMimeType(filename, contentType),
      'User-Agent': 'KnackBit-Course-Storage',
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
    throw new HttpError(502, parsed.message || `GitHub Release asset upload failed (${res.status}).`);
  }
  return parsed as GithubReleaseAsset;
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

    const release = await fetchCourseRelease(cfg, courseId);
    const releaseCreatorUid = parseReleaseCreatorUid(release?.body);

    const effectiveCanManage = access.courseExists
      ? access.canManage
      : access.isAdmin || (releaseCreatorUid !== '' && releaseCreatorUid === caller.uid);
    const effectiveCanDownload = access.courseExists
      ? access.canDownload
      : effectiveCanManage;

    const rawAssets = Array.isArray(release?.assets) ? release!.assets! : [];
    const mapped = rawAssets.map((a) => mapAssetSummary(a, release!.tag_name));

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

    const existingRelease = await fetchCourseRelease(cfg, courseId);
    if (!access.courseExists && existingRelease) {
      const releaseCreatorUid = parseReleaseCreatorUid(existingRelease.body);
      if (!access.isAdmin && releaseCreatorUid && releaseCreatorUid !== caller.uid) {
        throw new HttpError(403, 'You do not have permission to upload files to this draft course.');
      }
    }

    const release = existingRelease || (await ensureCourseRelease(cfg, courseId, caller.uid, access.courseTitle || courseTitle));
    const uploaded = await uploadAssetToRelease(cfg, release, filename, contentType, bytes);

    return jsonResponse(req, {
      ok: true,
      courseId,
      file: mapAssetSummary(uploaded, release.tag_name),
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

    const release = await fetchCourseRelease(cfg, courseId);
    if (!release) {
      throw new HttpError(404, 'Course release archive not found.');
    }
    if (!access.courseExists) {
      const releaseCreatorUid = parseReleaseCreatorUid(release.body);
      if (!access.isAdmin && releaseCreatorUid !== caller.uid) {
        throw new HttpError(403, 'You do not have permission to replace files on this course.');
      }
    }

    const ownsAssetInCourse = (release.assets || []).some((a) => String(a.id) === String(assetId));
    if (!ownsAssetInCourse) {
      throw new HttpError(404, 'Target file does not belong to this course.');
    }

    // Upload replacement first so failed uploads never lose existing content
    const newAsset = await uploadAssetToRelease(cfg, release, filename, contentType, bytes);
    await deleteReleaseAssetById(cfg, assetId);

    return jsonResponse(req, {
      ok: true,
      courseId,
      replacedAssetId: Number(assetId),
      file: mapAssetSummary(newAsset, release.tag_name),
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

    const release = await fetchCourseRelease(cfg, courseId);
    if (!release) {
      throw new HttpError(404, 'Course release archive not found.');
    }
    if (!access.courseExists) {
      const releaseCreatorUid = parseReleaseCreatorUid(release.body);
      if (!access.isAdmin && releaseCreatorUid !== caller.uid) {
        throw new HttpError(403, 'You do not have permission to delete files from this course.');
      }
    }

    const ownsAssetInCourse = (release.assets || []).some((a) => String(a.id) === String(assetId));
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
    const release = await fetchCourseRelease(cfg, courseId);
    if (!release) {
      throw new HttpError(404, 'Course release archive not found.');
    }

    const releaseCreatorUid = parseReleaseCreatorUid(release.body);
    const authorized = access.courseExists
      ? access.canDownload
      : access.isAdmin || (releaseCreatorUid !== '' && releaseCreatorUid === caller.uid);

    if (!authorized) {
      throw new HttpError(
        403,
        'Purchase and enrollment in this course is required before downloading course files.'
      );
    }

    const targetAsset = (release.assets || []).find((a) => String(a.id) === String(assetId));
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
        'User-Agent': 'KnackBit-Course-Storage',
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

export async function handleCourseThumbnailUpload(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    await verifyCaller(req);
    const cfg = requireConfiguredThumbnailsStorage();
    const { courseId, filename, bytes } = await extractUploadedFileFromRequest(req, false);

    if (bytes.length === 0) {
      throw new HttpError(400, 'Thumbnail image payload is empty.');
    }
    if (bytes.length > 10 * 1024 * 1024) {
      throw new HttpError(400, 'Thumbnail image must be 10 MB or smaller.');
    }
    const ext = path.extname(filename).toLowerCase();
    if (!ALLOWED_THUMBNAIL_EXTENSIONS.has(ext)) {
      throw new HttpError(400, 'Thumbnails must be PNG, JPG, or WEBP images.');
    }

    const safeCourse = SAFE_ID_RE.test(courseId) ? courseId : 'course';
    const uniqueName = `${safeCourse}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}_${filename}`;
    const repoPath = `${cfg.thumbnailsFolder}/${uniqueName}`;

    // Inspect default branch of Skillswpa repo (or use configured thumbnailsBranch from App.tsx)
    let branch = cfg.thumbnailsBranch;
    if (!branch) {
      const repoRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.thumbnailsRepo)}`,
        { headers: ghHeaders(cfg.token) }
      );
      if (repoRes.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
      if (repoRes.status === 403) throw new HttpError(403, 'GitHub PAT lacks repository permission (HTTP 403).');
      if (!repoRes.ok) {
        throw new HttpError(502, `Could not reach thumbnails repository "${cfg.owner}/${cfg.thumbnailsRepo}".`);
      }
      const repoJson = (await repoRes.json()) as { default_branch?: string };
      branch = repoJson.default_branch || 'main';
    }

    const putRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
        cfg.thumbnailsRepo
      )}/contents/${repoPath}`,
      {
        method: 'PUT',
        headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: `Add course thumbnail ${uniqueName}`,
          content: bytes.toString('base64'),
          branch,
        }),
      }
    );

    const putText = await putRes.text();
    let putJson: { content?: { download_url?: string; path?: string }; message?: string } = {};
    try {
      putJson = JSON.parse(putText) as typeof putJson;
    } catch {
      putJson = {};
    }

    if (!putRes.ok) {
      throw new HttpError(
        putRes.status === 403 ? 403 : 502,
        putJson.message || `Failed to upload thumbnail to ${cfg.thumbnailsRepo} (${putRes.status}).`
      );
    }

    const rawUrl =
      putJson.content?.download_url ||
      `https://raw.githubusercontent.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
        cfg.thumbnailsRepo
      )}/${encodeURIComponent(branch)}/${repoPath}`;

    return jsonResponse(req, {
      ok: true,
      url: rawUrl,
      filename: uniqueName,
      repo: cfg.thumbnailsRepo,
      path: putJson.content?.path || repoPath,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : 'Thumbnail upload failed.' }, status);
  }
}

// -----------------------------------------------------------------------------
// Certificate Details GitHub Release Sync (Uses KNACKBIT_CERTIFICATE_PLACEHOLDERS)
// -----------------------------------------------------------------------------
const SAFE_CERT_CODE_RE = /^[a-zA-Z0-9_-]{6,64}$/;

async function fetchReleaseByTag(
  token: string,
  owner: string,
  repo: string,
  tag: string
): Promise<GithubRelease | null> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}/releases/tags/${encodeURIComponent(tag)}`;
  const res = await fetch(url, { headers: ghHeaders(token) });
  if (res.status === 404) return null;
  if (res.status === 401) throw new HttpError(401, 'GitHub PAT rejected or expired (HTTP 401).');
  if (res.status === 403) throw new HttpError(403, 'GitHub PAT lacks repository permission (HTTP 403).');
  if (!res.ok) {
    const txt = await res.text();
    throw new HttpError(502, `GitHub Releases lookup failed (${res.status}): ${txt.slice(0, 200)}`);
  }
  return (await res.json()) as GithubRelease;
}

async function ensureCertificateRelease(
  cfg: ServerCertificateReleaseConfig
): Promise<GithubRelease> {
  const existing = await fetchReleaseByTag(cfg.token, cfg.owner, cfg.certificateRepo, cfg.releaseTag);
  if (existing) return existing;

  const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    cfg.certificateRepo
  )}/releases`;
  const payload = {
    tag_name: cfg.releaseTag,
    name: cfg.releaseName,
    body: JSON.stringify({
      managedBy: 'knackbit',
      type: 'certificates',
      description: 'Automated archive of verified KnackBit course completion certificate details (no PII).',
    }),
    draft: false,
    prerelease: false,
  };

  let res = await fetch(releasesUrl, {
    method: 'POST',
    headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });

  if (res.status === 422) {
    const initRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
        cfg.certificateRepo
      )}/contents/README.md`,
      {
        method: 'PUT',
        headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: 'Initialize KnackBit Certificates Repository',
          content: Buffer.from('# KnackBit Storage & Verified Certificates\n').toString('base64'),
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

  if (!res.ok) {
    if (res.status === 422) {
      const retry = await fetchReleaseByTag(cfg.token, cfg.owner, cfg.certificateRepo, cfg.releaseTag);
      if (retry) return retry;
    }
    const errTxt = await res.text();
    throw new HttpError(502, `Could not create certificate release (${res.status}): ${errTxt.slice(0, 200)}`);
  }

  return (await res.json()) as GithubRelease;
}

async function deleteNamedReleaseAssetIfExists(
  token: string,
  owner: string,
  repo: string,
  release: GithubRelease,
  assetName: string
): Promise<void> {
  const existing = (release.assets || []).find((a) => a.name === assetName);
  if (!existing) return;
  const delRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/releases/assets/${encodeURIComponent(String(existing.id))}`,
    {
      method: 'DELETE',
      headers: ghHeaders(token),
    }
  );
  if (delRes.status !== 404 && !delRes.ok) {
    const txt = await delRes.text();
    throw new HttpError(502, `Failed to replace existing certificate asset (${delRes.status}): ${txt.slice(0, 180)}`);
  }
}

export async function handleCertificateReleaseSync(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const cfg = resolveCertificateReleaseSettings(req);

    if (req.method === 'GET') {
      return jsonResponse(req, {
        ok: true,
        configured: Boolean(cfg.token && cfg.certificateRepo),
        owner: cfg.owner,
        repo: cfg.certificateRepo || null,
        releaseTag: cfg.releaseTag,
      });
    }

    if (req.method !== 'POST') {
      throw new HttpError(405, 'Method not allowed.');
    }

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
      throw new HttpError(403, 'You do not have permission to sync this certificate to GitHub Releases.');
    }

    if (!cfg.token || !cfg.certificateRepo) {
      return jsonResponse(req, {
        ok: true,
        synced: false,
        skipped: true,
        reason: 'GitHub token or certificate repository placeholder is not configured.',
      });
    }
    if (!SAFE_REPO_PART_RE.test(cfg.owner) || !SAFE_REPO_PART_RE.test(cfg.certificateRepo)) {
      throw new HttpError(500, 'Invalid GitHub owner or certificate repository placeholder in App.tsx.');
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
      verifyUrl: `https://knackbit.is-a.dev/verify/${encodeURIComponent(certificateCode)}`,
      syncedAt: new Date().toISOString(),
    };

    const release = await ensureCertificateRelease(cfg);
    const assetFilename = `${certificateCode}.json`;

    await deleteNamedReleaseAssetIfExists(cfg.token, cfg.owner, cfg.certificateRepo, release, assetFilename);
    if (oldCertificateCode && oldCertificateCode !== certificateCode) {
      await deleteNamedReleaseAssetIfExists(
        cfg.token,
        cfg.owner,
        cfg.certificateRepo,
        release,
        `${oldCertificateCode}.json`
      );
    }

    const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
    const uploadRes = await fetch(`${uploadBase}?name=${encodeURIComponent(assetFilename)}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'KnackBit-Certificates-Storage',
      },
      body: JSON.stringify(safePayload, null, 2),
    });

    const uploadTxt = await uploadRes.text();
    let uploadedAsset: { id?: number; name?: string; browser_download_url?: string; message?: string } = {};
    try {
      uploadedAsset = JSON.parse(uploadTxt) as typeof uploadedAsset;
    } catch {
      uploadedAsset = {};
    }

    if (!uploadRes.ok || !uploadedAsset.id) {
      throw new HttpError(
        502,
        uploadedAsset.message || `Failed to upload certificate JSON to GitHub Release (${uploadRes.status}).`
      );
    }

    return jsonResponse(req, {
      ok: true,
      synced: true,
      repo: `${cfg.owner}/${cfg.certificateRepo}`,
      releaseTag: cfg.releaseTag,
      releaseUrl:
        release.html_url ||
        `https://github.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
          cfg.certificateRepo
        )}/releases/tag/${encodeURIComponent(cfg.releaseTag)}`,
      assetName: uploadedAsset.name || assetFilename,
      assetUrl: uploadedAsset.browser_download_url || '',
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(
      req,
      { error: err instanceof Error ? err.message : 'Failed to sync certificate to GitHub Release.' },
      status
    );
  }
}

// -----------------------------------------------------------------------------
// Suspended Users GitHub Release Sync & Enforcement
// -----------------------------------------------------------------------------
async function ensureSuspendedUsersReleaseForRepo(
  cfg: ServerSuspendedUsersConfig,
  repo: string
): Promise<GithubRelease> {
  const existing = await fetchReleaseByTag(cfg.token, cfg.owner, repo, cfg.releaseTag);
  if (existing) return existing;

  const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(
    repo
  )}/releases`;
  const payload = {
    tag_name: cfg.releaseTag,
    name: cfg.releaseName,
    body: JSON.stringify({
      managedBy: 'knackbit',
      type: 'suspended-users',
      description: 'Automated archive of suspended KnackBit user accounts.',
    }),
    draft: false,
    prerelease: false,
  };

  let res = await fetch(releasesUrl, {
    method: 'POST',
    headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });

  if (res.status === 422) {
    const initRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(repo)}/contents/README.md`,
      {
        method: 'PUT',
        headers: ghHeaders(cfg.token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: 'Initialize KnackBit Storage Repository',
          content: Buffer.from('# KnackBit Storage\n').toString('base64'),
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

  if (!res.ok) {
    if (res.status === 422) {
      const retry = await fetchReleaseByTag(cfg.token, cfg.owner, repo, cfg.releaseTag);
      if (retry) return retry;
    }
    const errTxt = await res.text();
    throw new HttpError(
      res.status === 401 || res.status === 403 || res.status === 404 ? res.status : 502,
      `Could not create suspended-users release in ${cfg.owner}/${repo} (${res.status}): ${errTxt.slice(0, 180)}`
    );
  }

  return (await res.json()) as GithubRelease;
}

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
  repo?: string;
  releaseTag?: string;
  releaseUrl?: string;
  assetName?: string;
  assetUrl?: string;
}> {
  const cfg = resolveSuspendedUsersSettings(params.req);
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

  if (!cfg.token || !SAFE_REPO_PART_RE.test(cfg.owner) || cfg.candidateRepos.length === 0) {
    invalidateSuspendedArchiveCache(archive, null);
    return {
      ok: true,
      synced: false,
      skipped: true,
      reason: 'GitHub PAT or repository placeholders are not configured.',
      count: archive.count,
    };
  }

  let lastError: Error | null = null;
  for (const repo of cfg.candidateRepos) {
    try {
      const release = await ensureSuspendedUsersReleaseForRepo(cfg, repo);
      await deleteNamedReleaseAssetIfExists(cfg.token, cfg.owner, repo, release, SUSPENDED_USERS_ASSET_NAME);

      const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
      const uploadRes = await fetch(`${uploadBase}?name=${encodeURIComponent(SUSPENDED_USERS_ASSET_NAME)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent': 'KnackBit-Suspended-Users',
        },
        body: JSON.stringify(archive, null, 2),
      });

      const uploadTxt = await uploadRes.text();
      let uploadedAsset: { id?: number; name?: string; browser_download_url?: string; message?: string } = {};
      try {
        uploadedAsset = JSON.parse(uploadTxt) as typeof uploadedAsset;
      } catch {
        uploadedAsset = {};
      }

      if (!uploadRes.ok || !uploadedAsset.id) {
        throw new HttpError(
          uploadRes.status === 401 || uploadRes.status === 403 || uploadRes.status === 404 ? uploadRes.status : 502,
          uploadedAsset.message || `Failed to upload ${SUSPENDED_USERS_ASSET_NAME} (${uploadRes.status}).`
        );
      }

      invalidateSuspendedArchiveCache(archive, repo);
      return {
        ok: true,
        synced: true,
        count: archive.count,
        repo: `${cfg.owner}/${repo}`,
        releaseTag: cfg.releaseTag,
        releaseUrl:
          release.html_url ||
          `https://github.com/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(repo)}/releases/tag/${encodeURIComponent(
            cfg.releaseTag
          )}`,
        assetName: uploadedAsset.name || SUSPENDED_USERS_ASSET_NAME,
        assetUrl: uploadedAsset.browser_download_url || '',
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError || new HttpError(502, 'Unable to save suspended users archive to any configured GitHub repository.');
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

      const cfg = resolveSuspendedUsersSettings(req);
      const { archive, repo } = await readSuspendedArchiveFromGithub(cfg, true);
      return jsonResponse(req, {
        ok: true,
        isSuspended: false,
        configured: Boolean(cfg.token && cfg.candidateRepos.length > 0),
        owner: cfg.owner,
        repo: repo ? `${cfg.owner}/${repo}` : cfg.candidateRepos[0] ? `${cfg.owner}/${cfg.candidateRepos[0]}` : null,
        releaseTag: cfg.releaseTag,
        updatedAt: archive?.updatedAt || null,
        count: archive?.count ?? 0,
        suspendedUsers: archive?.suspendedUsers || [],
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
