import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const OWNER_EMAIL = 'tanishqlalwani202@gmail.com';
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_REPO_PART_RE = /^[a-zA-Z0-9._-]{1,100}$/;
const SAFE_ASSET_ID_RE = /^[0-9]{1,20}$/;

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
interface MinimalAdminQuery {
  limit(n: number): {
    get(): Promise<{ docs: Array<{ id: string; data(): Record<string, unknown> | undefined }> }>;
  };
}

interface MinimalAdminFirestore {
  doc(docPath: string): { get(): Promise<{ exists: boolean; id: string; data(): Record<string, unknown> | undefined }> };
  collection(name: string): MinimalAdminQuery & {
    orderBy(field: string, direction?: 'asc' | 'desc'): MinimalAdminQuery;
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

function cleanConfigVal(val: string | undefined): string {
  const trimmed = (val || "").trim();
  if (!trimmed || trimmed.startsWith("YOUR_")) return "";
  return trimmed;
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

export function buildCorsHeaders(req: Request): Headers {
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
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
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

export async function listFirestoreCollection(
  collectionName: string,
  idToken: string,
  maxDocs = 500,
  orderBy?: string
): Promise<Record<string, unknown>[]> {
  const db = await getOptionalAdminDb();
  if (db) {
    try {
      const baseCol = db.collection(collectionName);
      const queryRef = orderBy
        ? (() => {
            const [field, dirRaw] = orderBy.trim().split(/\s+/);
            return field
              ? baseCol.orderBy(field, dirRaw?.toLowerCase() === 'desc' ? 'desc' : 'asc')
              : baseCol;
          })()
        : baseCol;
      const snap = await queryRef.limit(maxDocs).get();
      return snap.docs.map((d: { id: string; data(): Record<string, unknown> | undefined }) => ({
        _id: d.id,
        ...(d.data() || {}),
      }));
    } catch {
      // Fallback to caller-token REST list if ADC unavailable
    }
  }

  const fetchPages = async (orderParam?: string): Promise<{ ok: boolean; docs: Record<string, unknown>[] }> => {
    const docs: Record<string, unknown>[] = [];
    let pageToken = '';
    while (docs.length < maxDocs) {
      const pageSize = Math.min(100, maxDocs - docs.length);
      const params = new URLSearchParams({ pageSize: String(pageSize) });
      if (orderParam) params.set('orderBy', orderParam);
      if (pageToken) params.set('pageToken', pageToken);

      const res = await fetch(`${FIRESTORE_REST_BASE}/${collectionName}?${params.toString()}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) {
        return { ok: false, docs };
      }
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
    return { ok: true, docs };
  };

  if (orderBy) {
    const ordered = await fetchPages(orderBy);
    if (ordered.ok) return ordered.docs;
  }
  const fallback = await fetchPages(undefined);
  return fallback.docs;
}

export async function queryFirestoreSubcollectionByDateRange(params: {
  parentDocPath: string;
  collectionId: string;
  dateField: string;
  startMs: number;
  endMs: number;
  idToken: string;
  limit?: number;
}): Promise<Record<string, unknown>[]> {
  const maxDocs = Math.min(Math.max(params.limit || 250, 1), 500);
  const res = await fetch(`${FIRESTORE_REST_BASE}/${params.parentDocPath}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: params.collectionId }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: params.dateField },
                  op: 'GREATER_THAN_OR_EQUAL',
                  value: { timestampValue: new Date(params.startMs).toISOString() },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: params.dateField },
                  op: 'LESS_THAN_OR_EQUAL',
                  value: { timestampValue: new Date(params.endMs).toISOString() },
                },
              },
            ],
          },
        },
        orderBy: [{ field: { fieldPath: params.dateField }, direction: 'DESCENDING' }],
        limit: maxDocs,
      },
    }),
  }).catch(() => null);

  if (res && res.ok) {
    const rows = (await res.json().catch(() => [])) as Array<{
      document?: { name?: string; fields?: Record<string, FirestoreValue> };
    }>;
    if (Array.isArray(rows)) {
      const out: Record<string, unknown>[] = [];
      for (const item of rows) {
        if (!item?.document) continue;
        const row: Record<string, unknown> = {
          _id: (item.document.name || '').split('/').pop() || '',
        };
        for (const [k, v] of Object.entries(item.document.fields || {})) {
          row[k] = decodeFirestoreValue(v);
        }
        out.push(row);
      }
      return out;
    }
  }

  // Safe fallback if runQuery endpoint is unavailable
  return listFirestoreCollection(`${params.parentDocPath}/${params.collectionId}`, params.idToken, 500);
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
  canUpload: boolean;
  canDelete: boolean;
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
    const isDemoOwner = Boolean(ownerUid && caller.uid === ownerUid);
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
      canUpload: isDemoOwner,
      canDelete: isAdmin || isDemoOwner,
      canManage: isDemoOwner,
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
      canUpload: false,
      canDelete: isAdmin,
      canManage: false,
      canDownload: isAdmin,
    };
  }

  const creatorId = String(courseDoc.creatorId || '').trim();
  const courseStatus = String(courseDoc.status || '').trim();
  const rawPrice = Number(courseDoc.price);
  const hasValidPrice = Number.isFinite(rawPrice) && rawPrice >= 0;
  const coursePrice = hasValidPrice ? rawPrice : Number.MAX_SAFE_INTEGER;
  const isFreeApproved = courseStatus === 'approved' && hasValidPrice && rawPrice === 0;
  const courseTitle = String(courseDoc.title || '');
  const isCourseCreator = Boolean(creatorId && caller.uid && creatorId === caller.uid);

  const enrollDoc = await readFirestoreDoc(`enrollments/${courseId}_${caller.uid}`, caller.idToken);
  const hasEnrollmentRecord = Boolean(
    enrollDoc &&
      String(enrollDoc.userId || '') === caller.uid &&
      String(enrollDoc.courseId || '') === courseId
  );
  const pricePaid = Number(enrollDoc?.pricePaid ?? 0);
  const hasPromoOrBundle = Boolean(
    (typeof enrollDoc?.promoCode === 'string' && enrollDoc.promoCode.trim()) ||
      (typeof enrollDoc?.bundleId === 'string' && enrollDoc.bundleId.trim())
  );
  const hasPurchased =
    hasEnrollmentRecord &&
    (isFreeApproved || (Number.isFinite(pricePaid) && pricePaid >= coursePrice) || hasPromoOrBundle);

  // Strictly creator-only uploads/edits; admins may only view and delete other people's courses.
  const canUpload = isCourseCreator;
  const canDelete = isCourseCreator || isAdmin;
  const canManage = isCourseCreator;
  const canDownload = isCourseCreator || isAdmin || (courseStatus === 'approved' && (hasPurchased || isFreeApproved));

  return {
    courseExists: true,
    isSkillDemo: false,
    skillDemoOwnerUid: '',
    courseTitle,
    creatorId,
    courseStatus,
    coursePrice: hasValidPrice ? rawPrice : 0,
    isOwnerRank,
    isAdmin,
    isCourseCreator,
    hasPurchased,
    canUpload,
    canDelete,
    canManage,
    canDownload,
  };
}

// -----------------------------------------------------------------------------
// Legacy GitHub Course Files Storage (Removed — use Internet Archive / B2)
// -----------------------------------------------------------------------------
export interface CoursePrivateFileSummary {
  id: number;
  name: string;
  displayName: string;
  size: number;
  contentType: string;
  kind: "zip" | "pdf" | "video" | "audio" | "document" | "image";
  createdAt: string;
  updatedAt: string;
  releaseTag: string;
  url: string;
}

const REMOVED_MSG = "Legacy GitHub storage has been removed. Use Internet Archive (CF Proxy) or Backblaze B2 storage.";

export async function handleCourseFilesStatus(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return handleOptions(req);
  try {
    await verifyCaller(req);
    return jsonResponse(req, {
      ok: true,
      tokenConfigured: false,
      privateRepoConfigured: false,
      ready: false,
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : "Status check failed." }, status);
  }
}

export async function handleCourseFilesList(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return handleOptions(req);
  try {
    const caller = await verifyCaller(req);
    const url = new URL(req.url, "http://localhost");
    const courseId = (url.searchParams.get("courseId") || "").trim();
    if (!SAFE_ID_RE.test(courseId)) {
      return jsonResponse(req, { error: "Invalid course ID." }, 400);
    }
    const access = await checkCourseAccess(courseId, caller);
    return jsonResponse(req, {
      ok: true,
      configured: false,
      courseId,
      courseExists: access.courseExists,
      canUpload: access.canUpload,
      canDelete: access.canDelete,
      canManage: access.canUpload,
      canDownload: access.canDownload,
      hasPurchased: access.hasPurchased,
      locked: !access.canDownload,
      fileCount: 0,
      files: [],
    });
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    return jsonResponse(req, { error: err instanceof Error ? err.message : "Unable to load course files." }, status);
  }
}

function goneResponse(req: Request): Response {
  if (req.method === "OPTIONS") return handleOptions(req);
  return jsonResponse(req, { error: REMOVED_MSG }, 410);
}

export async function handleCourseFilesUpload(req: Request): Promise<Response> { return goneResponse(req); }
export async function handleCourseFilesReplace(req: Request): Promise<Response> { return goneResponse(req); }
export async function handleCourseFilesDelete(req: Request): Promise<Response> { return goneResponse(req); }
export async function handleCourseFilesDownload(req: Request): Promise<Response> { return goneResponse(req); }
export async function handleSkillDemoUpload(req: Request): Promise<Response> { return goneResponse(req); }
export async function handleLegacySkillDemoUploadDisabled(req: Request): Promise<Response> { return goneResponse(req); }
export async function handleCourseThumbnailUpload(req: Request): Promise<Response> { return goneResponse(req); }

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
