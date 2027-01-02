import dotenv from 'dotenv';
dotenv.config();

import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { initializeApp as initializeAdminApp, cert, getApps } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore, FieldValue } from 'firebase-admin/firestore';
import { formatCourseDescriptionWithMeta } from './src/lib/courseMeta.ts';
import { isPrivateNoindexPath } from './src/lib/seoMeta.ts';
import { injectRouteSeoIntoHtml } from './src/lib/seoHtml.ts';
import {
  handleCertificateReleaseSync,
  handleCourseFilesReplace,
  handleCourseFilesUpload,
  handleCourseThumbnailUpload,
  handleSkillDemoUpload,
  handleSuspendedUsers,
  isCallerSuspendedOnServer,
  syncSuspendedUsersArchiveOnServer,
} from './api/course-files/_lib.ts';
import {
  handleCourseFilesDeleteFromStorage,
  handleCourseFilesDownloadFromStorage,
  handleCourseFilesListFromStorage,
  handleCourseFilesStatusFromStorage,
  handleTigrisDelete,
  handleTigrisMultipart,
  handleTigrisPresignDownload,
  handleTigrisPresignUpload,
  handleTigrisProxyUpload,
  handleTigrisPublicImage,
  handleTigrisServerTest,
  handleTigrisStatus,
  resolveTigrisConfig,
  runVideoServerDiagnostics,
  normalizeHttpsBaseUrlServer,
} from './api/tigris/_lib.ts';
import { handleEduhelpRequest } from './api/eduhelp/_lib.ts';
import { handleStreamVideoRequest } from './api/stream-video/_lib.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load Firebase applet configuration
const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId: string;
  firestoreDatabaseId: string;
};

// Initialize Firebase Admin SDK
let hasAdminCredentials = false;
if (getApps().length === 0) {
  const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (saRaw && saRaw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(saRaw);
      initializeAdminApp({
        credential: cert(parsed),
        projectId: firebaseConfig.projectId,
      });
      hasAdminCredentials = true;
    } catch (err) {
      console.warn('Invalid FIREBASE_SERVICE_ACCOUNT_KEY JSON, falling back to projectId-only init:', err);
      initializeAdminApp({ projectId: firebaseConfig.projectId });
    }
  } else {
    initializeAdminApp({ projectId: firebaseConfig.projectId });
  }
}

const adminAuth = getAdminAuth();
const adminDb = hasAdminCredentials
  ? getAdminFirestore(getApps()[0], firebaseConfig.firestoreDatabaseId)
  : null;

const EXCLUSIVE_ADMIN_EMAIL = 'tanishqlalwani202@gmail.com';
const DEFAULT_ADMIN_EMAILS = [EXCLUSIVE_ADMIN_EMAIL];

function getAdminAllowlist(): Set<string> {
  return new Set(DEFAULT_ADMIN_EMAILS);
}

// -----------------------------------------------------------------------------
// Auth & Admin Middleware
// -----------------------------------------------------------------------------
interface AuthenticatedRequest extends Request {
  user?: {
    uid: string;
    email: string;
    emailVerified: boolean;
    rawToken: string;
    isOwner?: boolean;
  };
}

async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Bearer authentication token.' });
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    return res.status(401).json({ error: 'Empty authentication token.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const caller = {
      uid: decoded.uid,
      email: (decoded.email || '').toLowerCase(),
      emailVerified: Boolean(decoded.email_verified),
      idToken,
    };
    const suspended = await isCallerSuspendedOnServer(caller);
    if (suspended) {
      return res.status(403).json({
        error: 'Your account has been suspended. All platform actions are disabled.',
        suspended: true,
      });
    }
    req.user = {
      uid: caller.uid,
      email: caller.email,
      emailVerified: caller.emailVerified,
      rawToken: idToken,
    };
    return next();
  } catch (err) {
    return res.status(401).json({
      error: 'Invalid or expired Firebase ID token.',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

async function checkIsAdminUser(
  uid: string,
  email: string,
  rawToken: string
): Promise<{ isAdmin: boolean; isOwner: boolean; rank: 'owner' | 'admin' | 'member' }> {
  const allowlist = getAdminAllowlist();
  const lowerEmail = (email || '').toLowerCase();
  if (lowerEmail && allowlist.has(lowerEmail)) {
    return { isAdmin: true, isOwner: true, rank: 'owner' };
  }

  let isPromotedAdmin = false;
  try {
    if (adminDb) {
      const snap = await adminDb.doc(`admins/${uid}`).get();
      isPromotedAdmin = snap.exists;
    } else if (rawToken) {
      const docData = await restGetDoc(`admins/${uid}`, rawToken);
      isPromotedAdmin = Boolean(docData);
    }
  } catch {
    isPromotedAdmin = false;
  }

  if (isPromotedAdmin) {
    return { isAdmin: true, isOwner: false, rank: 'admin' };
  }
  return { isAdmin: false, isOwner: false, rank: 'member' };
}

async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const status = await checkIsAdminUser(req.user.uid, req.user.email, req.user.rawToken);
  if (!status.isAdmin) {
    return res.status(403).json({ error: 'Forbidden: Administrator privileges required.' });
  }
  req.user.isOwner = status.isOwner;
  return next();
}

// -----------------------------------------------------------------------------
// Firestore REST Helper (Authenticated with Caller ID Token when ADC absent)
// -----------------------------------------------------------------------------
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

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

function encodeFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'string') return { stringValue: val };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(encodeFirestoreValue) } };
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeRestDoc(doc: { name: string; fields?: Record<string, FirestoreValue> }): Record<string, unknown> {
  const out: Record<string, unknown> = {
    _id: doc.name.split('/').pop() || '',
  };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

async function restGetDoc(docPath: string, token: string): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${FIRESTORE_REST_BASE}/${docPath}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Firestore REST GET ${docPath} failed (${res.status}): ${body}`);
  }
  const json = (await res.json()) as { name: string; fields?: Record<string, FirestoreValue> };
  return decodeRestDoc(json);
}

async function restListCollection(collectionName: string, token: string, maxDocs = 500): Promise<Record<string, unknown>[]> {
  const parts = collectionName.split('/').filter(Boolean);
  const collectionId = parts.pop() || collectionName;
  const parentPath = parts.join('/');
  const runQueryUrl = parentPath
    ? `${FIRESTORE_REST_BASE}/${parentPath}:runQuery`
    : `${FIRESTORE_REST_BASE}:runQuery`;

  const docs: Record<string, unknown>[] = [];
  let lastDocName = '';

  while (docs.length < maxDocs) {
    const pageSize = Math.min(100, maxDocs - docs.length);
    const structuredQuery: Record<string, unknown> = {
      from: [{ collectionId }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: pageSize,
    };
    if (lastDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: lastDocName }],
        before: false,
      };
    }

    const res = await fetch(runQueryUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ structuredQuery }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Firestore REST LIST ${collectionName} failed (${res.status}): ${body}`);
    }
    const rows = (await res.json()) as Array<{
      document?: { name: string; fields?: Record<string, FirestoreValue> };
    }>;
    const pageDocs = rows.map((r) => r.document).filter((d): d is { name: string; fields?: Record<string, FirestoreValue> } => Boolean(d));
    if (pageDocs.length === 0) break;

    docs.push(...pageDocs.map(decodeRestDoc));
    if (pageDocs.length < pageSize) break;
    lastDocName = pageDocs[pageDocs.length - 1].name;
  }

  return docs;
}

async function restCommitWrites(
  writes: Array<{
    type: 'set' | 'update';
    docPath: string;
    data: Record<string, unknown>;
    serverTimestampFields?: string[];
  }>,
  token: string
): Promise<void> {
  const fullRoot = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
  const restWrites = writes.map((w) => {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(w.data)) {
      if (w.serverTimestampFields?.includes(k)) continue;
      fields[k] = encodeFirestoreValue(v);
    }
    const writeObj: Record<string, unknown> = {
      update: {
        name: `${fullRoot}/${w.docPath}`,
        fields,
      },
    };
    if (w.type === 'update') {
      writeObj.updateMask = { fieldPaths: Object.keys(w.data) };
    }
    if (w.serverTimestampFields && w.serverTimestampFields.length > 0) {
      writeObj.updateTransforms = w.serverTimestampFields.map((fieldPath) => ({
        fieldPath,
        setToServerValue: 'REQUEST_TIME',
      }));
    }
    return writeObj;
  });

  const res = await fetch(`${FIRESTORE_REST_BASE}:commit`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ writes: restWrites }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Firestore REST commit failed (${res.status}): ${body}`);
  }
}

async function restDeleteDoc(docPath: string, token: string): Promise<void> {
  const res = await fetch(`${FIRESTORE_REST_BASE}/${docPath}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok && res.status !== 404) {
    const body = await res.text();
    throw new Error(`Firestore REST DELETE ${docPath} failed (${res.status}): ${body}`);
  }
}

// -----------------------------------------------------------------------------
// Admin Command Parser & Reference (42 Commands)
// -----------------------------------------------------------------------------
const SERVER_ADMIN_COMMANDS: Array<{
  command: string;
  usage: string;
  category: string;
  description: string;
  ownerOnly?: boolean;
}> = [
  { command: '/list', usage: '/List [filter]', category: 'Users & Profiles', description: 'Lists registered users, emails, usernames, statuses, and SkillCoin balances.' },
  { command: '/user', usage: '/user <target>', category: 'Users & Profiles', description: 'Shows full account, profile, wallet, XP, league, and streak details.' },
  { command: '/ban', usage: '/ban <target>', category: 'Users & Profiles', description: 'Suspends a user account (sets status to suspended).' },
  { command: '/unban', usage: '/unban <target>', category: 'Users & Profiles', description: 'Restores a suspended user account back to active status.' },
  { command: '/rename', usage: '/rename <target> <newName>', category: 'Users & Profiles', description: 'Updates a user displayName across users and publicProfiles.' },
  { command: '/setxp', usage: '/setxp <target> <xp>', category: 'Users & Profiles', description: 'Sets exact experience points (0–1,000,000) on a user profile.' },
  { command: '/addxp', usage: '/addxp <target> <amount>', category: 'Users & Profiles', description: 'Adds XP (1–100,000) to a user public profile.' },
  { command: '/setleague', usage: '/setleague <target> <tier>', category: 'Users & Profiles', description: 'Assigns league standing: Bronze, Silver, Gold, or Atelier.' },
  { command: '/giveani', usage: '/giveani <target> <0-14|id>', category: 'Users & Profiles', description: 'Grants and equips a profile entrance animation (1–14, or 0/none to clear).' },
  { command: '/setrole', usage: '/setrole <target> <member|admin>', category: 'Users & Profiles', description: 'Owner-only: Updates stored account role label (member or admin).', ownerOnly: true },
  { command: '/rankup', usage: '/rankup <target>', category: 'Users & Profiles', description: 'Owner-only: Promotes any user to Admin rank with full admin console access.', ownerOnly: true },
  { command: '/rankdown', usage: '/rankdown <target>', category: 'Users & Profiles', description: 'Owner-only: Removes Admin rank from a user and restores regular member access.', ownerOnly: true },
  { command: '/givem', usage: '/Givem #user #amount', category: 'SkillCoins & Wallets', description: 'Grants SkillCoins by UID, email, username, or #me (alias: /give).' },
  { command: '/takem', usage: '/Takem #user #amount', category: 'SkillCoins & Wallets', description: 'Deducts SkillCoins (alias: /take; prevents negative balance).' },
  { command: '/mint', usage: '/mint <amount>', category: 'SkillCoins & Wallets', description: 'Shortcut to grant SkillCoins directly to your own admin wallet (#me).' },
  { command: '/setcoins', usage: '/setcoins <target> <amount>', category: 'SkillCoins & Wallets', description: 'Sets a user wallet balance to an exact amount (0–100,000) and logs delta.' },
  { command: '/giveall', usage: '/giveall <amount>', category: 'SkillCoins & Wallets', description: 'Grants SkillCoins (1–1,000) to every active registered member.' },
  { command: '/resetwallet', usage: '/resetwallet <target>', category: 'SkillCoins & Wallets', description: 'Resets a user SkillCoin balance to 0 with an audit transaction.' },
  { command: '/tx', usage: '/tx <target> [limit]', category: 'SkillCoins & Wallets', description: 'Displays recent SkillCoin ledger transactions for a target user.' },
  { command: '/streak', usage: '/streak <target>', category: 'Streaks', description: 'Inspects current streak, longest streak, and last UTC claim date.' },
  { command: '/setstreak', usage: '/setstreak <target> <days>', category: 'Streaks', description: 'Sets current streak days (0–3,650) and updates longest streak.' },
  { command: '/resetstreak', usage: '/resetstreak <target>', category: 'Streaks', description: 'Resets a user current streak to 0 and clears last claim date.' },
  { command: '/courses', usage: '/courses [filter]', category: 'Courses & Skills', description: 'Lists courses (filter by status or title/creator keyword).' },
  { command: '/approvecourse', usage: '/approvecourse <courseId>', category: 'Courses & Skills', description: 'Approves a course so it appears publicly in the marketplace.' },
  { command: '/rejectcourse', usage: '/rejectcourse <courseId>', category: 'Courses & Skills', description: 'Marks a submitted course as rejected.' },
  { command: '/denycourse', usage: '/denycourse <courseId>', category: 'Courses & Skills', description: 'Marks a course as denied (alias for /rejectcourse).' },
  { command: '/approvechange', usage: '/approvechange <courseId>', category: 'Courses & Skills', description: 'Approves and applies a pending course update request to the live course.' },
  { command: '/rejectchange', usage: '/rejectchange <courseId> [reason]', category: 'Courses & Skills', description: 'Declines a pending course update request while keeping the unchanged course live.' },
  { command: '/suspendcourse', usage: '/suspendcourse <courseId>', category: 'Courses & Skills', description: 'Suspends a live course from marketplace enrollment.' },
  { command: '/setcourseprice', usage: '/setcourseprice <courseId> <0..50>', category: 'Courses & Skills', description: 'Changes a course price to 0 (Free) or 1–50 SkillCoins.' },
  { command: '/deletecourse', usage: '/deletecourse <courseId>', category: 'Courses & Skills', description: 'Permanently deletes a course record from Firestore.' },
  { command: '/deletelesson', usage: '/deletelesson <courseId> <lessonId>', category: 'Courses & Skills', description: 'Permanently deletes a specific lesson by ID from a course.' },
  { command: '/skills', usage: '/skills [filter]', category: 'Courses & Skills', description: 'Lists skill exchange listings by status or keyword.' },
  { command: '/approveskill', usage: '/approveskill <skillId>', category: 'Courses & Skills', description: 'Approves a community skill listing for Discover.' },
  { command: '/rejectskill', usage: '/rejectskill <skillId>', category: 'Courses & Skills', description: 'Rejects a pending or published skill listing.' },
  { command: '/deleteskill', usage: '/deleteskill <skillId>', category: 'Courses & Skills', description: 'Permanently removes a skill listing.' },
  { command: '/swaps', usage: '/swaps [status]', category: 'Platform & Moderation', description: 'Lists peer-to-peer skill swap requests across the platform.' },
  { command: '/reports', usage: '/reports [status]', category: 'Platform & Moderation', description: 'Lists safety & moderation reports (open, resolved, or dismissed).' },
  { command: '/resolvereport', usage: '/resolvereport <id> [resolved|dismissed]', category: 'Platform & Moderation', description: 'Resolves or dismisses an open safety moderation report.' },
  { command: '/categories', usage: '/categories', category: 'Platform & Moderation', description: 'Lists all SkillSwap skill and course categories.' },
  { command: '/addcategory', usage: '/addcategory <name>', category: 'Platform & Moderation', description: 'Creates a new SkillSwap category with auto-generated slug.' },
  { command: '/delcategory', usage: '/delcategory <idOrName>', category: 'Platform & Moderation', description: 'Deletes a category matching the specified ID or exact name.' },
  { command: '/notify', usage: '/notify <target|all> <message>', category: 'Platform & Moderation', description: 'Sends a system notification to one user or broadcasts to all users.' },
  { command: '/broadcast', usage: '/broadcast <header|popup|both|off|status> [Title | Message]', category: 'Platform & Moderation', description: 'Publishes a site-wide banner (1. header box at top, 2. popup after credits) or turns it off.' },
  { command: '/server', usage: '/server <status|set> [b2|archive] [https://worker-url]', category: 'Platform & Moderation', description: 'Switches active storage backend between Backblaze B2 (b2) and Internet Archive via Cloudflare Worker proxy (archive).' },
  { command: '/serverswitch', usage: '/serverswitch <archive|b2|status> [https://worker-url]', category: 'Platform & Moderation', description: 'Switches all storage (videos, docs, zips, thumbnails, avatars, certificates) between Internet Archive (CF Proxy) and Backblaze B2.' },
  { command: '/servertest', usage: '/servertest [archive|b2|all]', category: 'Platform & Moderation', description: 'Runs live connectivity, auth, and proxy-readiness diagnostics against Backblaze B2 and Internet Archive (CF Worker).' },
  { command: '/audit', usage: '/audit [limit]', category: 'Platform & Moderation', description: 'Lists recent entries recorded in immutable adminAuditLogs.' },
  { command: '/stats', usage: '/stats', category: 'Platform & Moderation', description: 'Displays live platform metrics (users, SC supply, courses, swaps, reports).' },
  { command: '/help', usage: '/help [category]', category: 'Platform & Moderation', description: 'Prints all admin & owner console commands and usage examples.' },
];

function tokenizeAdminCommand(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

class AdminCmdError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// -----------------------------------------------------------------------------
// Express App Setup
// -----------------------------------------------------------------------------
async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  async function forwardToWebCourseFilesHandler(
    webHandler: (request: globalThis.Request) => Promise<globalThis.Response>,
    req: Request,
    res: Response
  ) {
    try {
      const origin = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
      const fullUrl = new URL(req.originalUrl, origin).toString();
      const reqHeaders = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') reqHeaders.set(k, v);
        else if (Array.isArray(v)) reqHeaders.set(k, v.join(', '));
      }

      let bodyBytes: Uint8Array | undefined;
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
        bodyBytes = await new Promise<Uint8Array>((resolve, reject) => {
          const chunks: Buffer[] = [];
          let total = 0;
          const maxBytes = 100 * 1024 * 1024;
          req.on('data', (chunk: Buffer) => {
            total += chunk.length;
            if (total > maxBytes) {
              reject(new Error('File payload exceeds 100 MB limit.'));
              req.destroy();
              return;
            }
            chunks.push(chunk);
          });
          req.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
          req.on('error', reject);
        });
      }

      const webReq = new globalThis.Request(fullUrl, {
        method: req.method,
        headers: reqHeaders,
        body: bodyBytes ? (bodyBytes as unknown as BodyInit) : undefined,
      });

      const webRes = await webHandler(webReq);
      res.status(webRes.status);
      const hopByHopHeaders = new Set([
        'connection',
        'keep-alive',
        'proxy-authenticate',
        'proxy-authorization',
        'proxy-connection',
        'te',
        'trailer',
        'transfer-encoding',
        'upgrade',
      ]);
      webRes.headers.forEach((value, key) => {
        if (!hopByHopHeaders.has(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      if (!webRes.body) {
        return res.end();
      }
      const contentType = webRes.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream')) {
        res.flushHeaders();
        const reader = webRes.body.getReader();
        const abortOnClose = () => {
          void reader.cancel().catch(() => undefined);
        };
        req.on('close', abortOnClose);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0 && !res.writableEnded) {
              res.write(Buffer.from(value));
            }
          }
        } finally {
          req.off('close', abortOnClose);
        }
        if (!res.writableEnded) res.end();
        return undefined;
      }
      const arrBuf = await webRes.arrayBuffer();
      return res.send(Buffer.from(arrBuf));
    } catch (err) {
      if (res.headersSent || res.writableEnded) return undefined;
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Private course files endpoint error.',
      });
    }
  }

  app.all('/api/course-files/status', (req, res) => void forwardToWebCourseFilesHandler(handleCourseFilesStatusFromStorage, req, res));
  app.all('/api/course-files/list', (req, res) => void forwardToWebCourseFilesHandler(handleCourseFilesListFromStorage, req, res));
  app.all('/api/course-files/upload', (req, res) => void forwardToWebCourseFilesHandler(handleCourseFilesUpload, req, res));
  app.all('/api/course-files/replace', (req, res) => void forwardToWebCourseFilesHandler(handleCourseFilesReplace, req, res));
  app.all('/api/course-files/delete', (req, res) => void forwardToWebCourseFilesHandler(handleCourseFilesDeleteFromStorage, req, res));
  app.all('/api/course-files/download', (req, res) => void forwardToWebCourseFilesHandler(handleCourseFilesDownloadFromStorage, req, res));
  app.all('/api/course-files/thumbnail', (req, res) => void forwardToWebCourseFilesHandler(handleCourseThumbnailUpload, req, res));
  app.all('/api/course-files/skill-demo', (req, res) => void forwardToWebCourseFilesHandler(handleSkillDemoUpload, req, res));
  app.all('/api/certificates/release', (req, res) => void forwardToWebCourseFilesHandler(handleCertificateReleaseSync, req, res));
  app.all('/api/users/suspended', (req, res) => void forwardToWebCourseFilesHandler(handleSuspendedUsers, req, res));
  app.all('/api/tigris/status', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisStatus, req, res));
  app.all('/api/tigris/presign-upload', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisPresignUpload, req, res));
  app.all('/api/tigris/proxy-upload', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisProxyUpload, req, res));
  app.all('/api/tigris/multipart', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisMultipart, req, res));
  app.all('/api/tigris/presign-download', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisPresignDownload, req, res));
  app.all('/api/tigris/public-image', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisPublicImage, req, res));
  app.all('/api/tigris/test', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisServerTest, req, res));
  app.all('/api/tigris/delete', (req, res) => void forwardToWebCourseFilesHandler(handleTigrisDelete, req, res));
  app.all('/api/eduhelp', (req, res) => void forwardToWebCourseFilesHandler(handleEduhelpRequest, req, res));
  app.all('/api/stream-video', (req, res) => void forwardToWebCourseFilesHandler(handleStreamVideoRequest, req, res));

  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Authorization, Content-Type, x-file-name'
    );
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      projectId: firebaseConfig.projectId,
      adminSdkCredentials: hasAdminCredentials,
      videoServerConfigured: resolveTigrisConfig().configured,
    });
  });

  // ---------------------------------------------------------------------------
  // Admin Console Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/admin/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const status = await checkIsAdminUser(req.user!.uid, req.user!.email, req.user!.rawToken);
      res.json({
        isAdmin: status.isAdmin,
        isOwner: status.isOwner,
        rank: status.rank,
        uid: req.user!.uid,
        email: req.user!.email,
        emailVerified: req.user!.emailVerified,
        adminMode: hasAdminCredentials ? 'admin-sdk' : 'verified-token-rules',
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to verify admin status.' });
    }
  });

  app.post('/api/admin/command', requireAuth, requireAdmin, async (req: AuthenticatedRequest, res) => {
    const rawCommand = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
    if (!rawCommand) {
      return res.status(400).json({ error: `Empty command. Run /help to inspect all ${SERVER_ADMIN_COMMANDS.length} admin console commands.` });
    }

    const token = req.user!.rawToken;
    const actorUid = req.user!.uid;
    const actorEmail = req.user!.email || 'admin';
    const isOwnerActor = Boolean(req.user!.isOwner || actorEmail.toLowerCase() === EXCLUSIVE_ADMIN_EMAIL);
    const tokens = tokenizeAdminCommand(rawCommand);
    const rawHead = (tokens[0] || '').toLowerCase();
    const cmd = rawHead.startsWith('/') ? rawHead.slice(1) : rawHead;
    const args = tokens.slice(1);
    const cleanToken = (t: string | undefined) => (t || '').replace(/^[#@]+/, '').trim();
    const clampStr = (s: string, maxLen: number) => s.trim().slice(0, maxLen);

    const parseWholeInt = (val: string | undefined, min: number, max: number, label: string): number => {
      const clean = (val || '').replace(/^#/, '').trim();
      if (!/^\d+$/.test(clean)) {
        throw new AdminCmdError(400, `Invalid ${label}: must be a whole integer between ${min} and ${max}.`);
      }
      const n = Number(clean);
      if (!Number.isSafeInteger(n) || n < min || n > max) {
        throw new AdminCmdError(400, `Invalid ${label}: must be between ${min} and ${max}.`);
      }
      return n;
    };

    const listCol = async (colName: string, maxDocs = 500): Promise<Record<string, unknown>[]> => {
      if (adminDb) {
        const snap = await adminDb.collection(colName).limit(maxDocs).get();
        return snap.docs.map((d) => ({ _id: d.id, ...d.data() }));
      }
      return restListCollection(colName, token, maxDocs);
    };

    const getDocData = async (docPath: string): Promise<Record<string, unknown> | null> => {
      if (adminDb) {
        const snap = await adminDb.doc(docPath).get();
        return snap.exists ? ({ _id: snap.id, ...snap.data() } as Record<string, unknown>) : null;
      }
      return restGetDoc(docPath, token);
    };

    const commitWrites = async (
      writes: Array<{
        type: 'set' | 'update';
        docPath: string;
        data: Record<string, unknown>;
        serverTimestampFields?: string[];
      }>
    ) => {
      if (adminDb) {
        const batch = adminDb.batch();
        for (const w of writes) {
          const payload: Record<string, unknown> = { ...w.data };
          for (const tsKey of w.serverTimestampFields || []) {
            payload[tsKey] = FieldValue.serverTimestamp();
          }
          if (w.type === 'update') {
            batch.update(adminDb.doc(w.docPath), payload);
          } else {
            batch.set(adminDb.doc(w.docPath), payload, { merge: true });
          }
        }
        await batch.commit();
      } else {
        await restCommitWrites(writes, token);
      }
    };

    const deleteDocument = async (docPath: string) => {
      if (adminDb) {
        await adminDb.doc(docPath).delete();
      } else {
        await restDeleteDoc(docPath, token);
      }
    };

    const writeAuditOnly = async (params: {
      targetUserId?: string;
      targetLabel: string;
      amount?: number;
      beforeBalance?: number;
      afterBalance?: number;
      reason: string;
    }): Promise<string> => {
      const auditId = `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await commitWrites([
        {
          type: 'set',
          docPath: `adminAuditLogs/${auditId}`,
          data: {
            id: auditId,
            adminId: actorUid,
            adminEmail: actorEmail.slice(0, 256),
            command: rawCommand.slice(0, 240),
            targetUserId: (params.targetUserId || '').slice(0, 128),
            targetLabel: params.targetLabel.slice(0, 160),
            amount: Math.round(params.amount ?? 0),
            beforeBalance: Math.round(params.beforeBalance ?? 0),
            afterBalance: Math.round(params.afterBalance ?? 0),
            reason: params.reason.slice(0, 300),
            createdAt: new Date(),
          },
          serverTimestampFields: ['createdAt'],
        },
      ]);
      return auditId;
    };

    const loadDirectory = async () => {
      const [usersList, profilesList, walletsList, adminsList] = await Promise.all([
        listCol('users', 500),
        listCol('publicProfiles', 500),
        listCol('wallets', 500),
        listCol('admins', 200).catch(() => []),
      ]);
      const profileByUid = new Map<string, Record<string, unknown>>();
      for (const p of profilesList) profileByUid.set(String(p.uid || p._id), p);
      const walletByUid = new Map<string, Record<string, unknown>>();
      for (const w of walletsList) walletByUid.set(String(w.userId || w._id), w);
      const adminIds = new Set<string>(adminsList.map((a) => String(a.uid || a._id)));
      return { usersList, profileByUid, walletByUid, adminIds };
    };

    const resolveEffectiveRole = (u: Record<string, unknown> | null, uid: string, adminIds: Set<string>): string => {
      const email = String(u?.email || '').toLowerCase();
      if (email === EXCLUSIVE_ADMIN_EMAIL) return 'owner';
      if (adminIds.has(uid) || String(u?.role || '').toLowerCase() === 'admin') return 'admin';
      return 'member';
    };

    const resolveUserTarget = async (rawTarget: string | undefined) => {
      const key = cleanToken(rawTarget);
      if (!key) {
        throw new AdminCmdError(400, 'Target must specify #me, a username, an email, or a UID.');
      }
      const { usersList, profileByUid, walletByUid, adminIds } = await loadDirectory();
      if (key.toLowerCase() === 'me') {
        const u = usersList.find((row) => String(row.uid || row._id) === actorUid) || null;
        return {
          uid: actorUid,
          label: String(u?.email || actorEmail || actorUid),
          userDoc: u,
          profileDoc: profileByUid.get(actorUid) || null,
          walletDoc: walletByUid.get(actorUid) || null,
          adminIds,
        };
      }
      const needle = key.toLowerCase();
      const matches = usersList.filter((u) => {
        const uid = String(u.uid || u._id);
        const prof = profileByUid.get(uid);
        const email = String(u.email || '').toLowerCase();
        const username = String(prof?.username || '').toLowerCase();
        return uid.toLowerCase() === needle || email === needle || username === needle;
      });
      if (matches.length === 0) {
        throw new AdminCmdError(404, `Target user "#${key}" was not found. Use /List to inspect UIDs, usernames, or emails.`);
      }
      if (matches.length > 1) {
        throw new AdminCmdError(409, `Target "#${key}" matched multiple users. Specify exact UID or email.`);
      }
      const uid = String(matches[0].uid || matches[0]._id);
      return {
        uid,
        label: String(matches[0].email || matches[0].displayName || uid),
        userDoc: matches[0],
        profileDoc: profileByUid.get(uid) || null,
        walletDoc: walletByUid.get(uid) || null,
        adminIds,
      };
    };

    const adjustCoins = async (
      targetUid: string,
      targetLabel: string,
      currentWallet: Record<string, unknown> | null,
      signedDelta: number,
      reasonText: string
    ) => {
      const w = currentWallet || (await getDocData(`wallets/${targetUid}`));
      const beforeBalance = Number(w?.balance ?? 0);
      const totalEarned = Number(w?.totalEarned ?? 0);
      const totalSpent = Number(w?.totalSpent ?? 0);
      const afterBalance = beforeBalance + signedDelta;

      if (afterBalance < 0) {
        throw new AdminCmdError(
          400,
          `Insufficient balance: ${targetLabel} currently has ${beforeBalance} SkillCoins, cannot remove ${Math.abs(signedDelta)}.`
        );
      }

      const txId = `admintx_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const auditId = `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

      const writes: Array<{
        type: 'set' | 'update';
        docPath: string;
        data: Record<string, unknown>;
        serverTimestampFields?: string[];
      }> = [
        {
          type: 'set',
          docPath: `wallets/${targetUid}`,
          data: {
            userId: targetUid,
            balance: afterBalance,
            totalEarned: signedDelta > 0 ? totalEarned + signedDelta : totalEarned,
            totalSpent: signedDelta < 0 ? totalSpent + Math.abs(signedDelta) : totalSpent,
            lastActionRef: `admin_${auditId}`,
            updatedAt: new Date(),
          },
          serverTimestampFields: ['updatedAt'],
        },
        {
          type: 'set',
          docPath: `adminAuditLogs/${auditId}`,
          data: {
            id: auditId,
            adminId: actorUid,
            adminEmail: actorEmail.slice(0, 256),
            command: rawCommand.slice(0, 240),
            targetUserId: targetUid,
            targetLabel: targetLabel.slice(0, 160),
            amount: Math.abs(signedDelta),
            beforeBalance,
            afterBalance,
            reason: reasonText.slice(0, 300),
            createdAt: new Date(),
          },
          serverTimestampFields: ['createdAt'],
        },
      ];

      if (signedDelta !== 0) {
        writes.push({
          type: 'set',
          docPath: `coinTransactions/${txId}`,
          data: {
            id: txId,
            userId: targetUid,
            type: signedDelta > 0 ? 'admin_grant' : 'admin_deduct',
            amount: signedDelta,
            balanceAfter: afterBalance,
            reason: reasonText.slice(0, 240),
            relatedId: auditId,
            actorId: actorUid,
            createdAt: new Date(),
          },
          serverTimestampFields: ['createdAt'],
        });
      }

      await commitWrites(writes);
      return { beforeBalance, afterBalance, auditId };
    };

    try {
      // 1. /help
      if (cmd === 'help' || cmd === '?') {
        const catFilter = args.join(' ').trim().toLowerCase();
        const filtered = SERVER_ADMIN_COMMANDS.filter(
          (c) =>
            (isOwnerActor || !c.ownerOnly) &&
            (!catFilter ||
              c.category.toLowerCase().includes(catFilter) ||
              c.command.toLowerCase().includes(catFilter))
        );
        return res.json({
          ok: true,
          action: 'help',
          message: `Showing ${filtered.length} SkillSwap ${isOwnerActor ? 'Owner' : 'Admin'} Console command(s):`,
          lines: filtered.map((c) => `${c.usage}${c.ownerOnly ? ' [OWNER]' : ''} — ${c.description}`),
        });
      }

      // 2. /list
      if (cmd === 'list') {
        if (args.length > 1) throw new AdminCmdError(400, 'Usage: /List [optional-filter]');
        const { usersList, profileByUid, walletByUid, adminIds } = await loadDirectory();
        const filter = cleanToken(args[0]).toLowerCase();
        const combined = usersList
          .map((u) => {
            const uid = String(u.uid || u._id);
            const prof = profileByUid.get(uid);
            const wal = walletByUid.get(uid);
            return {
              uid,
              email: String(u.email || ''),
              displayName: String(u.displayName || prof?.displayName || 'Member'),
              username: String(prof?.username || ''),
              role: resolveEffectiveRole(u, uid, adminIds),
              status: String(u.status || 'active'),
              balance: Number(wal?.balance ?? 0),
            };
          })
          .filter((row) => {
            if (!filter) return true;
            return (
              row.uid.toLowerCase().includes(filter) ||
              row.email.toLowerCase().includes(filter) ||
              row.username.toLowerCase().includes(filter) ||
              row.displayName.toLowerCase().includes(filter) ||
              row.role.toLowerCase() === filter ||
              row.status.toLowerCase() === filter
            );
          });
        return res.json({
          ok: true,
          action: 'list',
          count: combined.length,
          users: combined,
          message: `Listed ${combined.length} user(s).`,
        });
      }

      // 3. /user <target>
      if (cmd === 'user') {
        if (args.length !== 1) throw new AdminCmdError(400, 'Usage: /user <target>');
        const target = await resolveUserTarget(args[0]);
        const st = await getDocData(`streaks/${target.uid}`);
        const effectiveRole = resolveEffectiveRole(target.userDoc, target.uid, target.adminIds);
        return res.json({
          ok: true,
          action: 'user',
          message: `Account summary for ${target.label}:`,
          lines: [
            `UID: ${target.uid}`,
            `Email: ${String(target.userDoc?.email || target.label)}`,
            `Display Name: ${String(target.userDoc?.displayName || target.profileDoc?.displayName || 'Member')}`,
            `Username: @${String(target.profileDoc?.username || 'n/a')}`,
            `Rank / Role: ${effectiveRole} · Status: ${String(target.userDoc?.status || 'active')}`,
            `Wallet: ${Number(target.walletDoc?.balance ?? 0)} SC (Earned: ${Number(target.walletDoc?.totalEarned ?? 0)} · Spent: ${Number(target.walletDoc?.totalSpent ?? 0)})`,
            `Standing: ${String(target.profileDoc?.league || 'Bronze')} League · ${Number(target.profileDoc?.xp ?? 0)} XP`,
            `Streak: ${Number(st?.currentStreak ?? 0)}d current (Longest: ${Number(st?.longestStreak ?? 0)}d · Last: ${String(st?.lastClaimDate || 'never')})`,
          ],
        });
      }

      // 4 & 5. /ban & /unban
      if (cmd === 'ban' || cmd === 'suspend' || cmd === 'unban' || cmd === 'restore') {
        if (args.length !== 1) throw new AdminCmdError(400, `Usage: /${cmd} <target>`);
        const target = await resolveUserTarget(args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        const nextStatus = cmd === 'ban' || cmd === 'suspend' ? 'suspended' : 'active';
        if (nextStatus === 'suspended' && (target.uid === actorUid || targetEmail === EXCLUSIVE_ADMIN_EMAIL)) {
          throw new AdminCmdError(400, 'Safety guard: cannot suspend the Owner or active admin account.');
        }
        await commitWrites([
          {
            type: 'update',
            docPath: `users/${target.uid}`,
            data: { status: nextStatus, updatedAt: new Date() },
            serverTimestampFields: ['updatedAt'],
          },
        ]);
        const auditId = await writeAuditOnly({
          targetUserId: target.uid,
          targetLabel: target.label,
          reason: `Account status changed to ${nextStatus} via Admin Console`,
        });
        let supabaseSyncNote = '';
        try {
          const allUsers = await listCol('users', 500);
          const syncRes = await syncSuspendedUsersArchiveOnServer({
            actorUid,
            actorLabel: actorEmail,
            idToken: token,
            overrideRecords: allUsers
              .filter((u) => String(u.status || '').toLowerCase() === 'suspended')
              .map((u) => ({
                uid: String(u.uid || u._id || ''),
                email: String(u.email || ''),
                displayName: String(u.displayName || 'Member'),
                role: resolveEffectiveRole(u, String(u.uid || u._id || ''), target.adminIds),
                status: 'suspended',
                updatedAt: new Date().toISOString(),
              })),
          });
          if (syncRes.synced) {
            supabaseSyncNote = ` · Supabase suspended list updated (${syncRes.count})`;
          }
        } catch (syncErr) {
          supabaseSyncNote = ` · Supabase sync warning: ${syncErr instanceof Error ? syncErr.message : 'failed'}`;
        }
        return res.json({
          ok: true,
          action: cmd,
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `User ${target.label} is now ${nextStatus}.${supabaseSyncNote}`,
        });
      }

      // 6. /rename <target> <newName>
      if (cmd === 'rename') {
        if (args.length < 2) throw new AdminCmdError(400, 'Usage: /rename <target> <newName>');
        const target = await resolveUserTarget(args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        if (!isOwnerActor && targetEmail === EXCLUSIVE_ADMIN_EMAIL) {
          throw new AdminCmdError(403, 'Safety guard: Owner account cannot be renamed.');
        }
        const newName = clampStr(args.slice(1).join(' '), 80);
        if (!newName) throw new AdminCmdError(400, 'New display name cannot be empty.');
        await commitWrites([
          { type: 'update', docPath: `users/${target.uid}`, data: { displayName: newName, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
          { type: 'update', docPath: `publicProfiles/${target.uid}`, data: { displayName: newName, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
        ]);
        const auditId = await writeAuditOnly({
          targetUserId: target.uid,
          targetLabel: target.label,
          reason: `Renamed user to "${newName}"`,
        });
        return res.json({
          ok: true,
          action: 'rename',
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Renamed ${target.label} to "${newName}".`,
        });
      }

      // 7 & 8. /setxp & /addxp
      if (cmd === 'setxp' || cmd === 'addxp') {
        if (args.length !== 2) throw new AdminCmdError(400, `Usage: /${cmd} <target> <amount>`);
        const target = await resolveUserTarget(args[0]);
        const val = parseWholeInt(args[1], cmd === 'addxp' ? 1 : 0, cmd === 'addxp' ? 100000 : 1000000, 'XP');
        const currentXp = Number(target.profileDoc?.xp ?? 0);
        const nextXp = cmd === 'addxp' ? currentXp + val : val;
        await commitWrites([
          { type: 'update', docPath: `publicProfiles/${target.uid}`, data: { xp: nextXp, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
        ]);
        const auditId = await writeAuditOnly({
          targetUserId: target.uid,
          targetLabel: target.label,
          amount: val,
          beforeBalance: currentXp,
          afterBalance: nextXp,
          reason: `Updated XP: ${currentXp} -> ${nextXp}`,
        });
        return res.json({
          ok: true,
          action: cmd,
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Updated XP for ${target.label}: ${currentXp} -> ${nextXp} XP.`,
        });
      }

      // 9. /setleague <target> <tier>
      if (cmd === 'setleague') {
        if (args.length !== 2) throw new AdminCmdError(400, 'Usage: /setleague <target> <Bronze|Silver|Gold|Atelier>');
        const target = await resolveUserTarget(args[0]);
        const leagueMap: Record<string, string> = {
          bronze: 'Bronze',
          silver: 'Silver',
          gold: 'Gold',
          atelier: 'Atelier',
        };
        const nextLeague = leagueMap[args[1].toLowerCase()];
        if (!nextLeague) throw new AdminCmdError(400, 'League must be Bronze, Silver, Gold, or Atelier.');
        await commitWrites([
          { type: 'update', docPath: `publicProfiles/${target.uid}`, data: { league: nextLeague, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
        ]);
        const auditId = await writeAuditOnly({
          targetUserId: target.uid,
          targetLabel: target.label,
          reason: `League changed to ${nextLeague}`,
        });
        return res.json({
          ok: true,
          action: 'setleague',
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Set ${target.label} league standing to ${nextLeague}.`,
        });
      }

      // 9b. /giveani <target> <0-14|id> (alias: /giveanimation)
      if (cmd === 'giveani' || cmd === 'giveanimation') {
        const aniList: Array<{ id: string; name: string }> = [
          { id: 'none', name: 'None' },
          { id: 'sakura_drift', name: 'Sakura Drift' },
          { id: 'emerald_aurora', name: 'Emerald Aurora' },
          { id: 'ember_sparks', name: 'Ember Sparks' },
          { id: 'cyber_matrix', name: 'Cyber Rain' },
          { id: 'lightning_pulse', name: 'Thunder Strike' },
          { id: 'frost_crystals', name: 'Winter Frost' },
          { id: 'golden_confetti', name: 'Gala Confetti' },
          { id: 'neon_plasma', name: 'Plasma Vortex' },
          { id: 'bioluminescence', name: 'Abyssal Glow' },
          { id: 'water_vortex', name: 'Water Vortex' },
          { id: 'meteor_shower', name: 'Meteor Shower' },
          { id: 'solar_eclipse', name: 'Solar Eclipse' },
          { id: 'sentinel_aegis', name: 'Sentinel Aegis' },
          { id: 'sovereign_rift', name: 'Sovereign Rift' },
        ];
        const formattedList = aniList
          .slice(1)
          .map((a, idx) => `${idx + 1}: ${a.name} (${a.id})`)
          .join('\n');

        if (args.length === 0 || args[0].toLowerCase() === 'list') {
          return res.json({
            ok: true,
            action: 'giveani_list',
            refreshScopes: [],
            message: `Usage: /giveani <email|uid|@username|#me> <0-14>\n0: None\n${formattedList}`,
          });
        }
        if (args.length !== 2) {
          throw new AdminCmdError(400, `Usage: /giveani <email|uid|@username|#me> <0-14>\n0: None\n${formattedList}`);
        }
        const target = await resolveUserTarget(args[0]);
        const rawSpec = args[1].trim().toLowerCase();
        let chosen: { id: string; name: string } | undefined;
        if (/^\d+$/.test(rawSpec)) {
          const idx = Number(rawSpec);
          if (idx >= 0 && idx < aniList.length) {
            chosen = aniList[idx];
          }
        } else {
          chosen = aniList.find((a) => a.id === rawSpec);
        }
        if (!chosen) {
          throw new AdminCmdError(
            400,
            `Invalid animation "${args[1]}". Pick 0–${aniList.length - 1} or an ID:\n0: None\n${formattedList}`
          );
        }
        const writes: Array<{
          type: 'update';
          docPath: string;
          data: Record<string, unknown>;
          serverTimestampFields: string[];
        }> = [
          {
            type: 'update',
            docPath: `publicProfiles/${target.uid}`,
            data: { profileAnimation: chosen.id, updatedAt: new Date() },
            serverTimestampFields: ['updatedAt'],
          },
        ];
        try {
          const portfolioDoc = await getDocData(`publicPortfolios/${target.uid}`);
          if (portfolioDoc) {
            writes.push({
              type: 'update',
              docPath: `publicPortfolios/${target.uid}`,
              data: { profileAnimation: chosen.id, updatedAt: new Date() },
              serverTimestampFields: ['updatedAt'],
            });
          }
        } catch {
          // Ignore optional portfolio sync failure
        }
        await commitWrites(writes);
        const auditId = await writeAuditOnly({
          targetUserId: target.uid,
          targetLabel: target.label,
          reason: `Granted profile animation: ${chosen.name} (${chosen.id})`,
        });
        return res.json({
          ok: true,
          action: 'giveani',
          auditId,
          refreshScopes: ['users', 'audit'],
          message:
            chosen.id === 'none'
              ? `Cleared profile animation for ${target.label}.`
              : `Equipped "${chosen.name}" (${chosen.id}) on ${target.label}.`,
        });
      }

      // 10. /setrole <target> <member|admin> (Owner only, hidden from Admins)
      if (cmd === 'setrole') {
        if (!isOwnerActor) {
          const visibleCount = SERVER_ADMIN_COMMANDS.filter((c) => !c.ownerOnly).length;
          throw new AdminCmdError(400, `Unknown command "${tokens[0]}". Run /help to inspect all ${visibleCount} commands.`);
        }
        if (args.length !== 2) throw new AdminCmdError(400, 'Usage: /setrole <target> <member|admin>');
        const target = await resolveUserTarget(args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        if (targetEmail === EXCLUSIVE_ADMIN_EMAIL) {
          throw new AdminCmdError(400, 'Safety guard: Owner rank cannot be downgraded via /setrole.');
        }
        const role = args[1].toLowerCase();
        if (role !== 'member' && role !== 'admin') throw new AdminCmdError(400, 'Role must be "member" or "admin".');
        if (role === 'admin') {
          const auditId = `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
          await commitWrites([
            {
              type: 'set',
              docPath: `admins/${target.uid}`,
              data: {
                uid: target.uid,
                email: (targetEmail || target.label).slice(0, 256),
                grantedBy: actorUid,
                createdAt: new Date(),
              },
              serverTimestampFields: ['createdAt'],
            },
            {
              type: 'update',
              docPath: `users/${target.uid}`,
              data: { role: 'admin', updatedAt: new Date() },
              serverTimestampFields: ['updatedAt'],
            },
            {
              type: 'set',
              docPath: `adminAuditLogs/${auditId}`,
              data: {
                id: auditId,
                adminId: actorUid,
                adminEmail: actorEmail.slice(0, 256),
                command: rawCommand.slice(0, 240),
                targetUserId: target.uid,
                targetLabel: target.label.slice(0, 160),
                amount: 0,
                beforeBalance: 0,
                afterBalance: 1,
                reason: `Updated account role to admin via /setrole`,
                createdAt: new Date(),
              },
              serverTimestampFields: ['createdAt'],
            },
          ]);
          return res.json({
            ok: true,
            action: 'setrole',
            targetUid: target.uid,
            targetLabel: target.label,
            auditId,
            refreshScopes: ['users', 'audit'],
            message: `Updated ${target.label} rank to admin.`,
          });
        }
        await deleteDocument(`admins/${target.uid}`);
        const auditId = `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await commitWrites([
          {
            type: 'update',
            docPath: `users/${target.uid}`,
            data: { role: 'member', updatedAt: new Date() },
            serverTimestampFields: ['updatedAt'],
          },
          {
            type: 'set',
            docPath: `adminAuditLogs/${auditId}`,
            data: {
              id: auditId,
              adminId: actorUid,
              adminEmail: actorEmail.slice(0, 256),
              command: rawCommand.slice(0, 240),
              targetUserId: target.uid,
              targetLabel: target.label.slice(0, 160),
              amount: 0,
              beforeBalance: 1,
              afterBalance: 0,
              reason: `Updated account role to member via /setrole`,
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          },
        ]);
        return res.json({
          ok: true,
          action: 'setrole',
          targetUid: target.uid,
          targetLabel: target.label,
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Updated ${target.label} rank to member.`,
        });
      }

      // 10b. /rankup <target> (Owner only, hidden from Admins)
      if (cmd === 'rankup') {
        if (!isOwnerActor) {
          const visibleCount = SERVER_ADMIN_COMMANDS.filter((c) => !c.ownerOnly).length;
          throw new AdminCmdError(400, `Unknown command "${tokens[0]}". Run /help to inspect all ${visibleCount} commands.`);
        }
        if (args.length !== 1) throw new AdminCmdError(400, 'Usage: /rankup <target>');
        const target = await resolveUserTarget(args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        if (targetEmail === EXCLUSIVE_ADMIN_EMAIL) {
          return res.json({
            ok: true,
            action: 'rankup',
            targetUid: target.uid,
            targetLabel: target.label,
            message: `${target.label} already holds Owner rank (highest privileges).`,
          });
        }
        const auditId = `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await commitWrites([
          {
            type: 'set',
            docPath: `admins/${target.uid}`,
            data: {
              uid: target.uid,
              email: (targetEmail || target.label).slice(0, 256),
              grantedBy: actorUid,
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          },
          {
            type: 'update',
            docPath: `users/${target.uid}`,
            data: { role: 'admin', updatedAt: new Date() },
            serverTimestampFields: ['updatedAt'],
          },
          {
            type: 'set',
            docPath: `adminAuditLogs/${auditId}`,
            data: {
              id: auditId,
              adminId: actorUid,
              adminEmail: actorEmail.slice(0, 256),
              command: rawCommand.slice(0, 240),
              targetUserId: target.uid,
              targetLabel: target.label.slice(0, 160),
              amount: 0,
              beforeBalance: 0,
              afterBalance: 1,
              reason: `Promoted ${target.label} to Admin rank via /rankup`,
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          },
        ]);
        return res.json({
          ok: true,
          action: 'rankup',
          targetUid: target.uid,
          targetLabel: target.label,
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Promoted ${target.label} to Admin rank.`,
        });
      }

      // 10c. /rankdown <target> (Owner only, hidden from Admins)
      if (cmd === 'rankdown') {
        if (!isOwnerActor) {
          const visibleCount = SERVER_ADMIN_COMMANDS.filter((c) => !c.ownerOnly).length;
          throw new AdminCmdError(400, `Unknown command "${tokens[0]}". Run /help to inspect all ${visibleCount} commands.`);
        }
        if (args.length !== 1) throw new AdminCmdError(400, 'Usage: /rankdown <target>');
        const target = await resolveUserTarget(args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        if (target.uid === actorUid || targetEmail === EXCLUSIVE_ADMIN_EMAIL) {
          throw new AdminCmdError(400, 'Safety guard: Owner rank cannot be removed.');
        }
        const isCurrentlyAdmin =
          target.adminIds.has(target.uid) || String(target.userDoc?.role || '').toLowerCase() === 'admin';
        if (!isCurrentlyAdmin) {
          throw new AdminCmdError(400, `${target.label} is already a regular member.`);
        }
        await deleteDocument(`admins/${target.uid}`);
        const auditId = `audit_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await commitWrites([
          {
            type: 'update',
            docPath: `users/${target.uid}`,
            data: { role: 'member', updatedAt: new Date() },
            serverTimestampFields: ['updatedAt'],
          },
          {
            type: 'set',
            docPath: `adminAuditLogs/${auditId}`,
            data: {
              id: auditId,
              adminId: actorUid,
              adminEmail: actorEmail.slice(0, 256),
              command: rawCommand.slice(0, 240),
              targetUserId: target.uid,
              targetLabel: target.label.slice(0, 160),
              amount: 0,
              beforeBalance: 1,
              afterBalance: 0,
              reason: `Removed Admin rank from ${target.label} via /rankdown`,
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          },
        ]);
        return res.json({
          ok: true,
          action: 'rankdown',
          targetUid: target.uid,
          targetLabel: target.label,
          auditId,
          refreshScopes: ['users', 'audit'],
          message: `Removed Admin rank from ${target.label} (now member).`,
        });
      }

      // 11, 12, 13. /givem, /takem, /mint
      if (cmd === 'givem' || cmd === 'give' || cmd === 'takem' || cmd === 'take' || cmd === 'mint') {
        const isMint = cmd === 'mint';
        if (isMint && args.length !== 1) throw new AdminCmdError(400, 'Usage: /mint <amount>');
        if (!isMint && args.length !== 2) throw new AdminCmdError(400, `Usage: /${cmd} #user #amount (or #me)`);
        const amount = parseWholeInt(isMint ? args[0] : args[1], 1, 100000, 'SkillCoins amount');
        const target = await resolveUserTarget(isMint ? 'me' : args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        const isGive = isMint || cmd === 'givem' || cmd === 'give';
        if (!isGive && !isOwnerActor && targetEmail === EXCLUSIVE_ADMIN_EMAIL) {
          throw new AdminCmdError(403, 'Cannot deduct SkillCoins from the Owner account.');
        }
        const delta = isGive ? amount : -amount;
        const mut = await adjustCoins(
          target.uid,
          target.label,
          target.walletDoc,
          delta,
          `${isGive ? 'Granted' : 'Removed'} ${amount} SkillCoins via Admin Console`
        );
        return res.json({
          ok: true,
          action: isGive ? 'givem' : 'takem',
          targetUid: target.uid,
          targetLabel: target.label,
          amount,
          beforeBalance: mut.beforeBalance,
          afterBalance: mut.afterBalance,
          auditId: mut.auditId,
          refreshScopes: ['users', 'audit', 'wallet'],
          message: `${isGive ? 'Granted' : 'Removed'} ${amount} SkillCoin(s) ${isGive ? 'to' : 'from'} ${target.label}. Balance: ${mut.beforeBalance} -> ${mut.afterBalance}.`,
        });
      }

      // 14 & 15. /setcoins & /resetwallet
      if (cmd === 'setcoins' || cmd === 'resetwallet') {
        if (cmd === 'setcoins' && args.length !== 2) throw new AdminCmdError(400, 'Usage: /setcoins <target> <amount>');
        if (cmd === 'resetwallet' && args.length !== 1) throw new AdminCmdError(400, 'Usage: /resetwallet <target>');
        const target = await resolveUserTarget(args[0]);
        const targetEmail = String(target.userDoc?.email || '').toLowerCase();
        if (!isOwnerActor && targetEmail === EXCLUSIVE_ADMIN_EMAIL) {
          throw new AdminCmdError(403, 'Cannot modify the Owner wallet directly.');
        }
        const desired = cmd === 'resetwallet' ? 0 : parseWholeInt(args[1], 0, 100000, 'target balance');
        const before = Number(target.walletDoc?.balance ?? 0);
        const delta = desired - before;
        if (Math.abs(delta) > 100000) {
          throw new AdminCmdError(400, 'Single balance adjustment cannot exceed 100,000 SkillCoins.');
        }
        const mut = await adjustCoins(target.uid, target.label, target.walletDoc, delta, `Admin set wallet balance: ${before} -> ${desired}`);
        return res.json({
          ok: true,
          action: cmd,
          targetUid: target.uid,
          targetLabel: target.label,
          amount: Math.abs(delta),
          beforeBalance: mut.beforeBalance,
          afterBalance: mut.afterBalance,
          auditId: mut.auditId,
          refreshScopes: ['users', 'audit', 'wallet'],
          message: `Set ${target.label} wallet balance to ${mut.afterBalance} SC (was ${mut.beforeBalance} SC).`,
        });
      }

      // 16. /giveall <amount>
      if (cmd === 'giveall') {
        if (args.length !== 1) throw new AdminCmdError(400, 'Usage: /giveall <amount>');
        const amount = parseWholeInt(args[0], 1, 1000, 'broadcast amount');
        const { usersList, walletByUid } = await loadDirectory();
        const activeUsers = usersList.filter((u) => String(u.status || 'active') === 'active').slice(0, 100);
        let updatedCount = 0;
        for (const u of activeUsers) {
          const uid = String(u.uid || u._id);
          const label = String(u.email || u.displayName || uid);
          await adjustCoins(uid, label, walletByUid.get(uid) || null, amount, `Global admin grant (+${amount} SC) via /giveall`);
          updatedCount += 1;
        }
        return res.json({
          ok: true,
          action: 'giveall',
          refreshScopes: ['users', 'audit', 'wallet'],
          message: `Granted +${amount} SkillCoin(s) to ${updatedCount} active member(s).`,
        });
      }

      // 17. /tx <target> [limit]
      if (cmd === 'tx') {
        if (args.length < 1 || args.length > 2) throw new AdminCmdError(400, 'Usage: /tx <target> [limit]');
        const target = await resolveUserTarget(args[0]);
        const maxRows = args[1] ? parseWholeInt(args[1], 1, 50, 'limit') : 15;
        const allTxs = await listCol('coinTransactions', 300);
        const filtered = allTxs
          .filter((t) => String(t.userId || '') === target.uid)
          .sort((a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime())
          .slice(0, maxRows);
        return res.json({
          ok: true,
          action: 'tx',
          count: filtered.length,
          message: `Loaded ${filtered.length} transaction(s) for ${target.label}.`,
          table: {
            headers: ['Type', 'Delta', 'After', 'Reason'],
            rows: filtered.map((t) => {
              const amt = Number(t.amount ?? 0);
              return [
                String(t.type || 'tx'),
                `${amt > 0 ? '+' : ''}${amt} SC`,
                `${Number(t.balanceAfter ?? 0)} SC`,
                String(t.reason || ''),
              ];
            }),
          },
        });
      }

      // 18, 19, 20. /streak, /setstreak, /resetstreak
      if (cmd === 'streak' || cmd === 'setstreak' || cmd === 'resetstreak') {
        const target = await resolveUserTarget(args[0]);
        const st = await getDocData(`streaks/${target.uid}`);
        const currentStreak = Number(st?.currentStreak ?? 0);
        const longestStreak = Number(st?.longestStreak ?? 0);
        const lastClaimDate = String(st?.lastClaimDate || '');
        const claimHistory = Array.isArray(st?.claimHistory) ? (st.claimHistory as string[]) : [];

        if (cmd === 'streak') {
          return res.json({
            ok: true,
            action: 'streak',
            message: `Streak stats for ${target.label}:`,
            lines: [
              `Current Streak: ${currentStreak} day(s)`,
              `Longest Streak: ${longestStreak} day(s)`,
              `Last UTC Claim Date: ${lastClaimDate || 'None yet'}`,
              `Recorded Days: ${claimHistory.slice(0, 7).join(', ') || 'None'}`,
            ],
          });
        }

        const nextDays = cmd === 'resetstreak' ? 0 : parseWholeInt(args[1], 0, 3650, 'streak days');
        const nextLongest = cmd === 'resetstreak' ? longestStreak : Math.max(longestStreak, nextDays);
        await commitWrites([
          {
            type: 'set',
            docPath: `streaks/${target.uid}`,
            data: {
              userId: target.uid,
              currentStreak: nextDays,
              longestStreak: nextLongest,
              lastClaimDate: cmd === 'resetstreak' ? '' : lastClaimDate,
              claimHistory,
              updatedAt: new Date(),
            },
            serverTimestampFields: ['updatedAt'],
          },
        ]);
        const auditId = await writeAuditOnly({
          targetUserId: target.uid,
          targetLabel: target.label,
          amount: nextDays,
          beforeBalance: currentStreak,
          afterBalance: nextDays,
          reason: `Admin set streak to ${nextDays} day(s)`,
        });
        return res.json({
          ok: true,
          action: cmd,
          auditId,
          refreshScopes: ['audit'],
          message: `Updated streak for ${target.label}: ${currentStreak} -> ${nextDays} day(s).`,
        });
      }

      // 21..26. Courses
      if (cmd === 'courses') {
        const all = await listCol('courses', 200);
        const filter = args.join(' ').trim().toLowerCase();
        const filtered = all.filter(
          (c) =>
            !filter ||
            String(c.status || '').toLowerCase() === filter ||
            String(c.title || '').toLowerCase().includes(filter) ||
            String(c.creatorName || '').toLowerCase().includes(filter) ||
            String(c.id || c._id).toLowerCase().includes(filter)
        );
        return res.json({
          ok: true,
          action: 'courses',
          count: filtered.length,
          message: `Found ${filtered.length} course(s).`,
          table: {
            headers: ['ID', 'Title', 'Creator', 'Status', 'Price', 'Views/Enr'],
            rows: filtered.map((c) => {
              const price = Number(c.price ?? 0);
              return [
                String(c.id || c._id),
                String(c.title || '').slice(0, 36),
                String(c.creatorName || ''),
                String(c.status || ''),
                price === 0 ? 'Free' : `${price} SC`,
                `${Number(c.uniqueViewsCount ?? 0)}/${Number(c.enrollmentsCount ?? 0)}`,
              ];
            }),
          },
        });
      }

      if (cmd === 'approvecourse' || cmd === 'rejectcourse' || cmd === 'denycourse' || cmd === 'suspendcourse') {
        if (args.length !== 1) throw new AdminCmdError(400, `Usage: /${cmd} <courseId>`);
        const courseId = cleanToken(args[0]);
        const nextStatus =
          cmd === 'approvecourse' ? 'approved' : cmd === 'suspendcourse' ? 'suspended' : 'rejected';
        const existingCourse = await getDocData(`courses/${courseId}`);
        const approverLabel = isOwnerActor ? `Owner (${EXCLUSIVE_ADMIN_EMAIL})` : `Admin (${actorEmail || actorUid})`;
        const courseUpdateData: Record<string, unknown> = {
          status: nextStatus,
          updatedAt: new Date(),
        };
        if (nextStatus === 'approved' && existingCourse) {
          courseUpdateData.description = formatCourseDescriptionWithMeta(
            String(existingCourse.description || ''),
            courseId,
            approverLabel
          );
        }
        const writes: Array<{
          type: 'set' | 'update';
          docPath: string;
          data: Record<string, unknown>;
          serverTimestampFields?: string[];
        }> = [
          { type: 'update', docPath: `courses/${courseId}`, data: courseUpdateData, serverTimestampFields: ['updatedAt'] },
        ];
        if (existingCourse?.creatorId) {
          const nid = `notif_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
          const statusLabel = nextStatus === 'approved' ? 'Approved & Live' : nextStatus === 'rejected' ? 'Declined' : 'Suspended';
          const courseTitle = clampStr(String(existingCourse.title || 'Course'), 80);
          writes.push({
            type: 'set',
            docPath: `notifications/${nid}`,
            data: {
              id: nid,
              userId: String(existingCourse.creatorId),
              type: 'course',
              title: `Course ${statusLabel}`,
              body:
                nextStatus === 'approved'
                  ? `"${courseTitle}" is now approved and live in the Course Marketplace.`
                  : `"${courseTitle}" was marked as ${nextStatus} by an administrator.`,
              read: false,
              relatedId: courseId,
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          });
        }
        await commitWrites(writes);
        const auditId = await writeAuditOnly({ targetLabel: `course:${courseId}`, reason: `Course status updated to ${nextStatus}` });
        return res.json({ ok: true, action: cmd, auditId, refreshScopes: ['courses', 'audit'], message: `Course "${courseId}" marked as ${nextStatus}.` });
      }

      if (cmd === 'approvechange' || cmd === 'rejectchange') {
        if (args.length < 1) throw new AdminCmdError(400, `Usage: /${cmd} <courseId>`);
        const courseId = cleanToken(args[0]);
        const note = args.slice(1).join(' ').trim();
        const decision = cmd === 'approvechange' ? 'approved' : 'rejected';
        const reqDoc = await getDocData(`courseChangeRequests/${courseId}`);
        if (!reqDoc) {
          throw new AdminCmdError(404, `No change request found for course "${courseId}".`);
        }

        if (decision === 'approved') {
          const [stagedLessons, currentLessons] = await Promise.all([
            listCol(`courseChangeRequests/${courseId}/lessons`, 500).catch(() => []),
            listCol(`courses/${courseId}/lessons`, 500).catch(() => []),
          ]);
          const currentById = new Set(currentLessons.map((l) => String(l.id || l._id)));
          const stagedIds = new Set(stagedLessons.map((l) => String(l.id || l._id)));
          for (const oldLesson of currentLessons) {
            const oldId = String(oldLesson.id || oldLesson._id);
            if (!stagedIds.has(oldId)) {
              await deleteDocument(`courses/${courseId}/lessons/${oldId}`);
            }
          }
          const lessonWrites = stagedLessons.map((l) => {
            const lid = String(l.id || l._id);
            const existsInCourse = currentById.has(lid);
            if (existsInCourse) {
              return {
                type: 'update' as const,
                docPath: `courses/${courseId}/lessons/${lid}`,
                data: {
                  order: Number(l.order || 1),
                  title: String(l.title || 'Lesson'),
                  contentType: String(l.contentType || 'video'),
                  mediaUrl: String(l.mediaUrl || ''),
                  altMediaUrl: String(l.altMediaUrl || ''),
                  filename: String(l.filename || ''),
                  durationLabel: String(l.durationLabel || ''),
                  notes: String(l.notes || ''),
                  isFreePreview: Boolean(l.isFreePreview),
                  assets: Array.isArray(l.assets) ? l.assets : [],
                  updatedAt: new Date(),
                },
                serverTimestampFields: ['updatedAt'],
              };
            }
            return {
              type: 'set' as const,
              docPath: `courses/${courseId}/lessons/${lid}`,
              data: {
                id: lid,
                courseId,
                creatorId: String(l.creatorId || reqDoc.creatorId),
                order: Number(l.order || 1),
                title: String(l.title || 'Lesson'),
                contentType: String(l.contentType || 'video'),
                mediaUrl: String(l.mediaUrl || ''),
                altMediaUrl: String(l.altMediaUrl || ''),
                filename: String(l.filename || ''),
                durationLabel: String(l.durationLabel || ''),
                notes: String(l.notes || ''),
                isFreePreview: Boolean(l.isFreePreview),
                assets: Array.isArray(l.assets) ? l.assets : [],
                createdAt: new Date(),
                updatedAt: new Date(),
              },
              serverTimestampFields: ['createdAt', 'updatedAt'],
            };
          });
          if (lessonWrites.length > 0) {
            for (let i = 0; i < lessonWrites.length; i += 400) {
              await commitWrites(lessonWrites.slice(i, i + 400));
            }
          }
          await commitWrites([
            {
              type: 'update',
              docPath: `courses/${courseId}`,
              data: {
                title: String(reqDoc.title || ''),
                description: String(reqDoc.description || ''),
                category: String(reqDoc.category || ''),
                level: String(reqDoc.level || 'Beginner'),
                price: Number(reqDoc.price ?? 0),
                thumbnailUrl: String(reqDoc.thumbnailUrl || ''),
                previewVideoUrl: String(reqDoc.previewVideoUrl || ''),
                assetUrl: String(reqDoc.assetUrl || ''),
                assetFilename: String(reqDoc.assetFilename || ''),
                syllabusSummary: String(reqDoc.syllabusSummary || ''),
                status: 'approved',
                updatedAt: new Date(),
              },
              serverTimestampFields: ['updatedAt'],
            },
          ]);
        }

        const reviewNote = clampStr(
          note || (decision === 'approved' ? 'Approved and applied to live course.' : 'Change request declined by admin.'),
          300
        );
        const nid = `notif_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const courseTitle = clampStr(String(reqDoc.title || 'Course'), 80);
        await commitWrites([
          {
            type: 'update',
            docPath: `courseChangeRequests/${courseId}`,
            data: { status: decision, reviewNote, updatedAt: new Date() },
            serverTimestampFields: ['updatedAt'],
          },
          {
            type: 'set',
            docPath: `notifications/${nid}`,
            data: {
              id: nid,
              userId: String(reqDoc.creatorId),
              type: 'course',
              title: decision === 'approved' ? 'Course Update Approved' : 'Course Update Declined',
              body:
                decision === 'approved'
                  ? `Your submitted changes for "${courseTitle}" are now approved and live.`
                  : `Your proposed edits for "${courseTitle}" were declined. The previous approved version stays live.`,
              read: false,
              relatedId: courseId,
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          },
        ]);

        const auditId = await writeAuditOnly({
          targetLabel: `course:${courseId}`,
          reason: `Course change request ${decision}${note ? `: ${note}` : ''}`,
        });
        return res.json({
          ok: true,
          action: cmd,
          auditId,
          refreshScopes: ['courses', 'audit'],
          message:
            decision === 'approved'
              ? `Approved and applied staged changes for course "${courseId}".`
              : `Declined staged changes for course "${courseId}". Live version stayed unchanged.`,
        });
      }

      if (cmd === 'setcourseprice') {
        if (args.length !== 2) throw new AdminCmdError(400, 'Usage: /setcourseprice <courseId> <0..50>');
        const courseId = cleanToken(args[0]);
        const price = parseWholeInt(args[1], 0, 50, 'course price');
        await commitWrites([
          { type: 'update', docPath: `courses/${courseId}`, data: { price, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
        ]);
        const auditId = await writeAuditOnly({ targetLabel: `course:${courseId}`, amount: price, reason: `Course price set to ${price} SC` });
        return res.json({
          ok: true,
          action: 'setcourseprice',
          auditId,
          refreshScopes: ['courses', 'audit'],
          message: `Updated price for course "${courseId}" to ${price === 0 ? 'Free' : `${price} SC`}.`,
        });
      }

      if (cmd === 'deletecourse') {
        if (args.length !== 1) throw new AdminCmdError(400, 'Usage: /deletecourse <courseId>');
        const courseId = cleanToken(args[0]);
        await deleteDocument(`courses/${courseId}`);
        const auditId = await writeAuditOnly({ targetLabel: `course:${courseId}`, reason: `Permanently deleted course ${courseId}` });
        return res.json({ ok: true, action: 'deletecourse', auditId, refreshScopes: ['courses', 'audit'], message: `Deleted course "${courseId}".` });
      }

      if (cmd === 'deletelesson') {
        if (args.length !== 2) throw new AdminCmdError(400, 'Usage: /deletelesson <courseId> <lessonId>');
        const courseId = cleanToken(args[0]);
        const lessonId = cleanToken(args[1]);
        await deleteDocument(`courses/${courseId}/lessons/${lessonId}`);
        await deleteDocument(`courseChangeRequests/${courseId}/lessons/${lessonId}`).catch(() => {});
        const auditId = await writeAuditOnly({
          targetLabel: `lesson:${courseId}/${lessonId}`,
          reason: `Permanently deleted lesson ${lessonId} from course ${courseId}`,
        });
        return res.json({
          ok: true,
          action: 'deletelesson',
          auditId,
          refreshScopes: ['courses', 'audit'],
          message: `Permanently deleted lesson "${lessonId}" from course "${courseId}".`,
        });
      }

      // 27..30. Skills
      if (cmd === 'skills') {
        const all = await listCol('skills', 200);
        const filter = args.join(' ').trim().toLowerCase();
        const filtered = all.filter(
          (s) =>
            !filter ||
            String(s.status || '').toLowerCase() === filter ||
            String(s.title || '').toLowerCase().includes(filter) ||
            String(s.ownerName || '').toLowerCase().includes(filter) ||
            String(s.id || s._id).toLowerCase().includes(filter)
        );
        return res.json({
          ok: true,
          action: 'skills',
          count: filtered.length,
          message: `Found ${filtered.length} skill listing(s).`,
          table: {
            headers: ['ID', 'Title', 'Owner', 'Category', 'Status'],
            rows: filtered.map((s) => [
              String(s.id || s._id),
              String(s.title || '').slice(0, 34),
              String(s.ownerName || ''),
              String(s.category || ''),
              String(s.status || ''),
            ]),
          },
        });
      }

      if (cmd === 'approveskill' || cmd === 'rejectskill') {
        if (args.length !== 1) throw new AdminCmdError(400, `Usage: /${cmd} <skillId>`);
        const skillId = cleanToken(args[0]);
        const nextStatus = cmd === 'approveskill' ? 'approved' : 'rejected';
        await commitWrites([
          { type: 'update', docPath: `skills/${skillId}`, data: { status: nextStatus, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
        ]);
        const auditId = await writeAuditOnly({ targetLabel: `skill:${skillId}`, reason: `Skill listing status set to ${nextStatus}` });
        return res.json({ ok: true, action: cmd, auditId, refreshScopes: ['skills', 'audit'], message: `Skill listing "${skillId}" is now ${nextStatus}.` });
      }

      if (cmd === 'deleteskill') {
        if (args.length !== 1) throw new AdminCmdError(400, 'Usage: /deleteskill <skillId>');
        const skillId = cleanToken(args[0]);
        await deleteDocument(`skills/${skillId}`);
        const auditId = await writeAuditOnly({ targetLabel: `skill:${skillId}`, reason: `Deleted skill listing ${skillId}` });
        return res.json({ ok: true, action: 'deleteskill', auditId, refreshScopes: ['skills', 'audit'], message: `Deleted skill listing "${skillId}".` });
      }

      // 31..39. Platform & Moderation
      if (cmd === 'swaps') {
        const swaps = await listCol('swapRequests', 150);
        const filter = cleanToken(args[0]).toLowerCase();
        const filtered = swaps.filter((sw) => !filter || String(sw.status || '').toLowerCase() === filter);
        return res.json({
          ok: true,
          action: 'swaps',
          count: filtered.length,
          message: `Listed ${filtered.length} skill swap(s).`,
          table: {
            headers: ['ID', 'From', 'To', 'Exchange', 'Status'],
            rows: filtered.map((sw) => [
              String(sw.id || sw._id),
              String(sw.fromUserName || ''),
              String(sw.toUserName || ''),
              `${String(sw.offeredSkill || '')} <-> ${String(sw.requestedSkill || '')}`.slice(0, 36),
              String(sw.status || ''),
            ]),
          },
        });
      }

      if (cmd === 'reports') {
        const all = await listCol('reports', 150);
        const filter = cleanToken(args[0]).toLowerCase();
        const filtered = all.filter((r) => !filter || String(r.status || '').toLowerCase() === filter);
        return res.json({
          ok: true,
          action: 'reports',
          count: filtered.length,
          message: `Listed ${filtered.length} moderation report(s).`,
          table: {
            headers: ['ID', 'Type', 'Target', 'Status', 'Reason'],
            rows: filtered.map((r) => [
              String(r.id || r._id),
              String(r.targetType || ''),
              String(r.targetId || ''),
              String(r.status || ''),
              String(r.reason || '').slice(0, 36),
            ]),
          },
        });
      }

      if (cmd === 'resolvereport') {
        if (args.length < 1 || args.length > 2) throw new AdminCmdError(400, 'Usage: /resolvereport <reportId> [resolved|dismissed]');
        const reportId = cleanToken(args[0]);
        const nextStatus = (args[1] || 'resolved').toLowerCase() === 'dismissed' ? 'dismissed' : 'resolved';
        await commitWrites([
          { type: 'update', docPath: `reports/${reportId}`, data: { status: nextStatus, updatedAt: new Date() }, serverTimestampFields: ['updatedAt'] },
        ]);
        const auditId = await writeAuditOnly({ targetLabel: `report:${reportId}`, reason: `Report marked as ${nextStatus}` });
        return res.json({ ok: true, action: 'resolvereport', auditId, refreshScopes: ['reports', 'audit'], message: `Report "${reportId}" marked as ${nextStatus}.` });
      }

      if (cmd === 'categories') {
        const list = (await listCol('skillCategories', 100)).sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0));
        return res.json({
          ok: true,
          action: 'categories',
          count: list.length,
          message: `Found ${list.length} stored category record(s).`,
          table: {
            headers: ['ID', 'Name', 'Slug', 'Order'],
            rows: list.map((c) => [String(c.id || c._id), String(c.name || ''), String(c.slug || ''), String(c.sortOrder ?? 0)]),
          },
        });
      }

      if (cmd === 'addcategory') {
        const name = clampStr(args.join(' '), 60);
        if (name.length < 2) throw new AdminCmdError(400, 'Usage: /addcategory <name> (at least 2 chars)');
        const id = `cat_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'category';
        await commitWrites([
          {
            type: 'set',
            docPath: `skillCategories/${id}`,
            data: {
              id,
              name,
              slug,
              description: `Community courses and skills in ${name}`.slice(0, 240),
              sortOrder: 50,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
            serverTimestampFields: ['createdAt', 'updatedAt'],
          },
        ]);
        const auditId = await writeAuditOnly({ targetLabel: `category:${id}`, reason: `Created category "${name}"` });
        return res.json({ ok: true, action: 'addcategory', auditId, refreshScopes: ['categories', 'audit'], message: `Created category "${name}" (ID: ${id}).` });
      }

      if (cmd === 'delcategory') {
        if (args.length < 1) throw new AdminCmdError(400, 'Usage: /delcategory <idOrName>');
        const needle = args.join(' ').trim().toLowerCase();
        const cats = await listCol('skillCategories', 100);
        const found = cats.find(
          (c) =>
            String(c.id || c._id).toLowerCase() === needle ||
            String(c.name || '').toLowerCase() === needle ||
            String(c.slug || '').toLowerCase() === needle
        );
        if (!found) throw new AdminCmdError(404, `Category "${args.join(' ')}" was not found in Firestore.`);
        const cid = String(found.id || found._id);
        await deleteDocument(`skillCategories/${cid}`);
        const auditId = await writeAuditOnly({ targetLabel: `category:${cid}`, reason: `Deleted category ${String(found.name || cid)}` });
        return res.json({ ok: true, action: 'delcategory', auditId, refreshScopes: ['categories', 'audit'], message: `Deleted category "${String(found.name || cid)}" (${cid}).` });
      }

      if (cmd === 'notify') {
        if (args.length < 2) throw new AdminCmdError(400, 'Usage: /notify <target|all> <message>');
        const rawTarget = cleanToken(args[0]);
        const fullBody = args.slice(1).join(' ').trim();
        const [maybeTitle, maybeBody] = fullBody.includes('|')
          ? fullBody.split('|', 2).map((s) => s.trim())
          : ['SkillSwap Studio Notice', fullBody];
        const title = clampStr(maybeTitle || 'SkillSwap Notice', 120);
        const body = clampStr(maybeBody || fullBody, 320);
        if (!body) throw new AdminCmdError(400, 'Notification message body cannot be empty.');

        if (rawTarget.toLowerCase() === 'all') {
          const { usersList } = await loadDirectory();
          const activeUsers = usersList.filter((u) => String(u.status || 'active') === 'active').slice(0, 100);
          await commitWrites(
            activeUsers.map((u) => {
              const nid = `notif_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
              return {
                type: 'set' as const,
                docPath: `notifications/${nid}`,
                data: {
                  id: nid,
                  userId: String(u.uid || u._id),
                  type: 'system',
                  title,
                  body,
                  read: false,
                  relatedId: 'admin_broadcast',
                  createdAt: new Date(),
                },
                serverTimestampFields: ['createdAt'],
              };
            })
          );
          const auditId = await writeAuditOnly({ targetLabel: `broadcast:${activeUsers.length}_users`, reason: `Broadcast notification: ${title}` });
          return res.json({ ok: true, action: 'notify', auditId, refreshScopes: ['audit'], message: `Broadcast system notification to ${activeUsers.length} active user(s).` });
        }

        const target = await resolveUserTarget(rawTarget);
        const nid = `notif_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        await commitWrites([
          {
            type: 'set',
            docPath: `notifications/${nid}`,
            data: {
              id: nid,
              userId: target.uid,
              type: 'system',
              title,
              body,
              read: false,
              relatedId: 'admin_direct',
              createdAt: new Date(),
            },
            serverTimestampFields: ['createdAt'],
          },
        ]);
        const auditId = await writeAuditOnly({ targetUserId: target.uid, targetLabel: target.label, reason: `Sent notification: ${title}` });
        return res.json({ ok: true, action: 'notify', auditId, refreshScopes: ['audit'], message: `Sent notification to ${target.label}.` });
      }

      if (cmd === 'broadcast') {
        if (args.length < 1) {
          throw new AdminCmdError(400, 'Usage: /broadcast <header|1|popup|2|both|off|status> [Title | Message]');
        }
        const modeArg = cleanToken(args[0]).toLowerCase();
        type BroadcastSlot = 'header' | 'popup';

        if (modeArg === 'status') {
          const [hDoc, pDoc] = await Promise.all([
            getDocData('broadcasts/header'),
            getDocData('broadcasts/popup'),
          ]);
          return res.json({
            ok: true,
            action: 'broadcast',
            message: 'Current Broadcast Settings:',
            lines: [
              `1. Header (top box): ${hDoc?.active ? `ACTIVE (#${Number(hDoc.revision ?? 1)}) — ${hDoc.title ? `${String(hDoc.title)}: ` : ''}${String(hDoc.message || '')}` : 'OFF'}`,
              `2. Popup (after credits): ${pDoc?.active ? `ACTIVE (#${Number(pDoc.revision ?? 1)}) — ${pDoc.title ? `${String(pDoc.title)}: ` : ''}${String(pDoc.message || '')}` : 'OFF'}`,
            ],
          });
        }

        const writeBroadcastSlot = async (slot: BroadcastSlot, active: boolean, titleVal: string, messageVal: string) => {
          const prevDoc = await getDocData(`broadcasts/${slot}`);
          const prevRev = prevDoc ? Number(prevDoc.revision ?? 0) : 0;
          await commitWrites([
            {
              type: 'set',
              docPath: `broadcasts/${slot}`,
              data: {
                id: slot,
                mode: slot,
                active,
                title: clampStr(titleVal, 120),
                message: clampStr(messageVal, 2000),
                format: 'text',
                smlSource: '',
                audience: 'all',
                pinned: false,
                expiresAt: '',
                authorId: actorUid,
                revision: prevRev + 1,
                updatedAt: new Date(),
              },
              serverTimestampFields: ['updatedAt'],
            },
          ]);
        };

        if (modeArg === 'off' || modeArg === 'clear' || modeArg === 'disable' || modeArg === 'stop') {
          const which = cleanToken(args[1] || 'all').toLowerCase();
          const targets: BroadcastSlot[] =
            which === 'header' || which === '1'
              ? ['header']
              : which === 'popup' || which === '2'
              ? ['popup']
              : ['header', 'popup'];
          for (const slot of targets) {
            await writeBroadcastSlot(slot, false, '', '');
          }
          const auditId = await writeAuditOnly({
            targetLabel: `broadcast:${targets.join('+')}`,
            reason: `Disabled ${targets.join(' & ')} broadcast(s)`,
          });
          return res.json({
            ok: true,
            action: 'broadcast',
            auditId,
            refreshScopes: ['audit'],
            message: `Cleared ${targets.join(' and ')} broadcast(s).`,
          });
        }

        const resolveModes = (m: string): BroadcastSlot[] | null => {
          if (m === 'header' || m === '1' || m === 'top' || m === 'box' || m === 'h') return ['header'];
          if (m === 'popup' || m === '2' || m === 'modal' || m === 'credits' || m === 'p') return ['popup'];
          if (m === 'both' || m === 'all') return ['header', 'popup'];
          return null;
        };

        const targetModes = resolveModes(modeArg);
        if (!targetModes) {
          throw new AdminCmdError(400, 'First argument must be header (1), popup (2), both, status, or off.');
        }

        const rawText = args.slice(1).join(' ').trim();
        if (!rawText) {
          throw new AdminCmdError(400, `Usage: /broadcast ${modeArg} <message> (or Title | Message)`);
        }

        const [parsedTitle, parsedMsg] = rawText.includes('|')
          ? rawText.split('|', 2).map((s) => s.trim())
          : ['', rawText];
        const finalMsg = clampStr(parsedMsg || rawText, 600);
        const finalTitle = clampStr(
          parsedTitle || (targetModes.includes('popup') ? 'SkillSwap Announcement' : 'Notice'),
          120
        );

        for (const slot of targetModes) {
          await writeBroadcastSlot(slot, true, finalTitle, finalMsg);
        }

        const auditId = await writeAuditOnly({
          targetLabel: `broadcast:${targetModes.join('+')}`,
          reason: `Published ${targetModes.join(' & ')} broadcast: ${finalMsg.slice(0, 120)}`,
        });
        return res.json({
          ok: true,
          action: 'broadcast',
          auditId,
          refreshScopes: ['audit'],
          message: `Published broadcast to ${targetModes.map((m) => (m === 'header' ? '1. Header (top box)' : '2. Popup (after credits)')).join(' & ')}.`,
        });
      }

      if (cmd === 'servertest') {
        const rawTarget = cleanToken(args[0] || 'all').toLowerCase();
        const target: 'all' | 'active' | 'b2' | 'archive' =
          rawTarget === 'b2' || rawTarget === 'backblaze'
            ? 'b2'
            : rawTarget === 'archive' || rawTarget === 'ia' || rawTarget === 'internetarchive'
              ? 'archive'
              : rawTarget === 'active'
                ? 'active'
                : 'all';
        const current = await getDocData('platformSettings/videoServer');
        const currentProvider: 'b2' | 'archive' =
          String(current?.provider || 'archive').toLowerCase() === 'b2' ? 'b2' : 'archive';
        const currentWorkerUrl =
          normalizeHttpsBaseUrlServer(String(current?.cfWorkerBaseUrl || '')) ||
          normalizeHttpsBaseUrlServer(process.env.CF_ARCHIVE_WORKER_URL || '') ||
          'https://nameless-bar-9553.tanishqlalwani1.workers.dev';

        const report = await runVideoServerDiagnostics({
          target,
          activeConfig: {
            provider: currentProvider,
            cfWorkerBaseUrl: currentWorkerUrl,
          },
        });
        const allCheckedOk =
          (report.b2 ? report.b2.ok : true) && (report.archive ? report.archive.ok : true);
        return res.json({
          ok: true,
          action: 'servertest',
          message: allCheckedOk
            ? 'Storage server connectivity checks passed.'
            : 'One or more storage server checks need attention.',
          lines: report.summaryLines,
        });
      }

      if (cmd === 'server' || cmd === 'serverswitch') {
        const subArg = cleanToken(args[0] || 'status').toLowerCase();
        const current = await getDocData('platformSettings/videoServer');
        const currentProvider: 'b2' | 'archive' =
          String(current?.provider || 'archive').toLowerCase() === 'b2' ? 'b2' : 'archive';
        const currentWorkerUrl =
          String(current?.cfWorkerBaseUrl || '').trim() ||
          'https://nameless-bar-9553.tanishqlalwani1.workers.dev';

        if (subArg === 'status' || subArg === 'info' || subArg === 'get') {
          return res.json({
            ok: true,
            action: cmd,
            message: `Active storage backend: ${currentProvider === 'archive' ? 'Internet Archive (CF Proxy)' : 'Backblaze B2'}.`,
            lines: [
              `Provider: ${currentProvider}`,
              `CF Worker URL: ${currentWorkerUrl || '(not set yet)'}`,
              'Archive bucket & secrets stay strictly inside Worker/server env vars.',
              currentWorkerUrl
                ? `Health check: ${currentWorkerUrl}/health`
                : 'Usage: /serverswitch archive https://your-worker.workers.dev',
              'Switch back anytime: /serverswitch b2 · Run /servertest to verify.',
            ],
          });
        }

        const normalizeProvider = (raw: string | undefined): 'b2' | 'archive' | null => {
          const clean = String(raw || '').trim().toLowerCase();
          if (clean === 'b2' || clean === 'backblaze' || clean === 'tigris' || clean === 's3') return 'b2';
          if (
            clean === 'archive' ||
            clean === 'ia' ||
            clean === 'internetarchive' ||
            clean === 'internet-archive' ||
            clean === 'archive.org'
          ) {
            return 'archive';
          }
          return null;
        };

        const isSetVerb = subArg === 'set' || subArg === 'use' || subArg === 'switch';
        const targetProvider = isSetVerb ? normalizeProvider(args[1]) : normalizeProvider(subArg);
        if (!targetProvider) {
          throw new AdminCmdError(400, 'Usage: /serverswitch <archive|b2|status> [https://your-worker.workers.dev]');
        }

        const urlArg = isSetVerb ? args[2] : args[1];
        let nextWorkerUrl = currentWorkerUrl;

        if (urlArg !== undefined) {
          const trimmedUrl = String(urlArg || '').trim().replace(/\/+$/, '');
          if (trimmedUrl) {
            let parsedUrl: URL;
            try {
              parsedUrl = new URL(trimmedUrl);
            } catch {
              throw new AdminCmdError(400, 'Cloudflare Worker URL must be a valid https:// URL.');
            }
            if (parsedUrl.protocol !== 'https:') {
              throw new AdminCmdError(400, 'Cloudflare Worker URL must use https://.');
            }
            nextWorkerUrl = `${parsedUrl.origin}${parsedUrl.pathname.replace(/\/+$/, '')}`.slice(0, 500);
          } else {
            nextWorkerUrl = '';
          }
        }

        if (targetProvider === 'archive' && !nextWorkerUrl) {
          throw new AdminCmdError(
            400,
            'Provide your deployed Cloudflare Worker URL first: /serverswitch archive https://your-worker.workers.dev'
          );
        }

        await commitWrites([
          {
            type: 'set',
            docPath: 'platformSettings/videoServer',
            data: {
              id: 'videoServer',
              provider: targetProvider,
              cfWorkerBaseUrl: nextWorkerUrl,
              updatedBy: actorUid,
              updatedAt: new Date(),
            },
            serverTimestampFields: ['updatedAt'],
          },
        ]);

        const auditId = await writeAuditOnly({
          targetLabel: `server:${targetProvider}`,
          reason:
            targetProvider === 'archive'
              ? `Switched storage backend to Internet Archive CF Proxy (${nextWorkerUrl})`
              : 'Switched storage backend to Backblaze B2',
        });

        return res.json({
          ok: true,
          action: cmd,
          auditId,
          refreshScopes: ['audit'],
          message:
            targetProvider === 'archive'
              ? `Storage switched to Internet Archive (CF Proxy: ${nextWorkerUrl}).`
              : 'Storage switched to Backblaze B2.',
          lines:
            targetProvider === 'archive'
              ? [
                  'Provider: archive (all files via CF Worker expiring links)',
                  `CF Worker URL: ${nextWorkerUrl}`,
                  'Run /servertest to verify Worker + secrets.',
                ]
              : ['Provider: b2 (Backblaze B2 + CDN)'],
        });
      }

      if (cmd === 'audit') {
        const maxRows = args[0] ? parseWholeInt(args[0], 1, 100, 'limit') : 15;
        const logs = (await listCol('adminAuditLogs', 150))
          .sort((a, b) => new Date(String(b.createdAt || 0)).getTime() - new Date(String(a.createdAt || 0)).getTime())
          .slice(0, maxRows);
        return res.json({
          ok: true,
          action: 'audit',
          count: logs.length,
          message: `Loaded ${logs.length} recent audit log entry(ies).`,
          table: {
            headers: ['Command', 'Target', 'Delta', 'Reason'],
            rows: logs.map((l) => [
              String(l.command || ''),
              String(l.targetLabel || ''),
              `${Number(l.beforeBalance ?? 0)} -> ${Number(l.afterBalance ?? 0)}`,
              String(l.reason || '').slice(0, 38),
            ]),
          },
        });
      }

      if (cmd === 'stats') {
        const [{ usersList, walletByUid }, allCourses, allSkills, allReports, allSwaps] = await Promise.all([
          loadDirectory(),
          listCol('courses', 200),
          listCol('skills', 200),
          listCol('reports', 200),
          listCol('swapRequests', 200),
        ]);
        const activeCount = usersList.filter((u) => String(u.status || 'active') === 'active').length;
        const suspendedCount = usersList.length - activeCount;
        let totalSupply = 0;
        for (const w of walletByUid.values()) totalSupply += Number(w.balance ?? 0);
        const approvedCourses = allCourses.filter((c) => c.status === 'approved').length;
        const pendingCourses = allCourses.filter((c) => c.status === 'pending').length;
        const openReports = allReports.filter((r) => r.status === 'open').length;

        return res.json({
          ok: true,
          action: 'stats',
          message: 'SkillSwap Platform Snapshot:',
          lines: [
            `Users: ${usersList.length} total (${activeCount} active, ${suspendedCount} suspended)`,
            `SkillCoins in Circulation: ${totalSupply} SC across ${walletByUid.size} wallet(s)`,
            `Courses: ${allCourses.length} total (${approvedCourses} approved, ${pendingCourses} pending)`,
            `Skill Listings: ${allSkills.length} total`,
            `Skill Swaps: ${allSwaps.length} tracked`,
            `Safety Reports: ${openReports} open (${allReports.length} total)`,
          ],
        });
      }

      throw new AdminCmdError(
        400,
        `Unknown command "${tokens[0]}". Run /help to inspect all ${SERVER_ADMIN_COMMANDS.length} commands.`
      );
    } catch (err) {
      if (err instanceof AdminCmdError) {
        return res.status(err.status).json({ error: err.message });
      }
      console.error('Admin command execution failed:', err);
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Admin command execution failed.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Rewarded-Ad SSV Status Endpoint (Never fakes verified rewards)
  // ---------------------------------------------------------------------------
  app.post('/api/rewards/ad-verify', requireAuth, (_req, res) => {
    const ssvConfigured = Boolean(process.env.REWARDED_AD_SSV_SECRET);
    if (!ssvConfigured) {
      return res.status(501).json({
        configured: false,
        verified: false,
        error:
          'Rewarded-ad server-side verification (SSV) is not configured. SkillSwap never awards coins without a cryptographic ad-network callback.',
      });
    }
    return res.status(400).json({
      configured: true,
      verified: false,
      error: 'Missing signed ad-network completion token.',
    });
  });

  // ---------------------------------------------------------------------------
  // First-Party Android APK Proxy (Masks external host in browser URL bar)
  // ---------------------------------------------------------------------------
  const SKILLSWAP_APK_SOURCE_URL =
    (process.env.APK_DOWNLOAD_URL || '').trim() ||
    'https://github.com/rdpaction7/Skillswpa/releases/download/V200/knackbit.apk';
  const isValidApkSourceUrl = (raw: string): boolean => {
    if (!raw) return false;
    try {
      return new URL(raw).protocol === 'https:';
    } catch {
      return false;
    }
  };

  const handleApkDownload = async (req: Request, res: Response) => {
    if (!isValidApkSourceUrl(SKILLSWAP_APK_SOURCE_URL)) {
      return req.method === 'HEAD'
        ? res.status(503).end()
        : res.status(503).send('SkillSwap APK download URL is not configured.');
    }
    if (req.method === 'HEAD') {
      try {
        let probe = await fetch(SKILLSWAP_APK_SOURCE_URL, {
          method: 'HEAD',
          redirect: 'follow',
          headers: { 'User-Agent': 'SkillSwap-App-Downloader' },
        });
        if (probe.status === 405 || probe.status === 501) {
          probe = await fetch(SKILLSWAP_APK_SOURCE_URL, {
            method: 'GET',
            redirect: 'follow',
            headers: { 'User-Agent': 'SkillSwap-App-Downloader', Range: 'bytes=0-0' },
          });
        }
        if (!probe.ok) {
          return res.status(502).end();
        }
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="skillswap.apk"');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        const len = probe.headers.get('content-length');
        if (len) res.setHeader('Content-Length', len);
        return res.status(200).end();
      } catch {
        return res.status(502).end();
      }
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="skillswap.apk"');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    try {
      const upstreamRes = await fetch(SKILLSWAP_APK_SOURCE_URL, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'SkillSwap-App-Downloader',
        },
      });
      if (!upstreamRes.ok || !upstreamRes.body) {
        return res.status(502).send('SkillSwap APK is temporarily unavailable.');
      }
      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      const nodeStream = Readable.fromWeb(
        upstreamRes.body as unknown as import('stream/web').ReadableStream
      );
      req.on('close', () => {
        if (!res.writableEnded) nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).send('Failed to stream APK.');
        else res.end();
      });
      return nodeStream.pipe(res);
    } catch {
      return res.status(502).send('Unable to reach SkillSwap APK download server.');
    }
  };

  app.get('/api/download/apk', handleApkDownload);
  app.get('/api/download/knackbit.apk', handleApkDownload);
  app.get('/api/download/skillswap.apk', handleApkDownload);

  // ---------------------------------------------------------------------------
  // SEO: X-Robots-Tag for private/admin/API routes + robots.txt, sitemap.xml & Zoho verification
  // ---------------------------------------------------------------------------
  app.use((req, res, next) => {
    const search = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    if (isPrivateNoindexPath(req.path, search)) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    }
    next();
  });

  const serveStaticSeoFile = (filename: string, contentType: string) => (_req: Request, res: Response) => {
    const prodFile = path.resolve(__dirname, 'dist', filename);
    const pubFile = path.resolve(__dirname, 'public', filename);
    const target = fs.existsSync(prodFile) ? prodFile : pubFile;
    if (!fs.existsSync(target)) {
      return res.status(404).type('text/plain').send('Not found');
    }
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.sendFile(target);
  };

  app.get('/robots.txt', serveStaticSeoFile('robots.txt', 'text/plain; charset=utf-8'));
  app.get('/sitemap.xml', serveStaticSeoFile('sitemap.xml', 'application/xml; charset=utf-8'));
  app.get('/zohoverify/verifyforzoho.html', serveStaticSeoFile('zohoverify/verifyforzoho.html', 'text/html; charset=utf-8'));
  app.get('/favicon.png', serveStaticSeoFile('favicon.png', 'image/png'));
  app.get('/favicon-48x48.png', serveStaticSeoFile('favicon-48x48.png', 'image/png'));
  app.get('/favicon-192x192.png', serveStaticSeoFile('favicon-192x192.png', 'image/png'));
  app.get('/apple-touch-icon.png', serveStaticSeoFile('apple-touch-icon.png', 'image/png'));
  app.get('/favicon.ico', serveStaticSeoFile('favicon.ico', 'image/x-icon'));

  // ---------------------------------------------------------------------------
  // Vite Middleware (Dev) or Static Production Bundle (Prod)
  // ---------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      const baseHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
      app.use(
        express.static(distPath, {
          index: false,
          setHeaders: (res, filePath) => {
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
          },
        })
      );
      app.get('*', (req, res) => {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(injectRouteSeoIntoHtml(baseHtml, req.path, req.originalUrl));
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          status: 'ok',
          service: 'SkillSwap API & Media Storage Server',
          endpoints: ['/api/health', '/api/tigris/status', '/api/admin/status', '/api/admin/command'],
        });
      });
    }
  }

  const PORT = Number(process.env.PORT) || 3000;
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`SkillSwap server listening on http://localhost:${PORT}`);
  });
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  httpServer.requestTimeout = 300_000;
}

startServer().catch((err) => {
  console.error('Failed to start SkillSwap server:', err);
  process.exit(1);
});
