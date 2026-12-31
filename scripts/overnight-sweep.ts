/**
 * SkillSwap — Overnight Staged Video Archival Sweep with Dynamic IA Item Rotation
 *
 * Implements Stage 2 of the Zero-Cost Two-Stage Video Ingestion & Streaming Architecture:
 * 1. Connects to the named Firebase Firestore database (never `(default)`).
 * 2. Scans `courses/{courseId}/privateFiles` for staged Backblaze B2 files.
 * 3. Streams files sequentially (never in parallel, with polite pacing & backoff)
 *    from Backblaze B2 directly into unrelated Internet Archive item buckets
 *    (rotating to a new random identifier every 50 files, derive disabled).
 * 4. Atomically cuts over Firestore `releaseTag: 'archive'` and playback URL
 *    (plus any matching course/lesson mediaUrl references).
 * 5. Purges the temporary copy from Backblaze B2 only after IA + Firestore succeed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, cert, getApp, getApps } from 'firebase-admin/app';
import {
  FieldValue,
  getFirestore,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';

const MAX_FILES_PER_BUCKET = 50;
const INTER_FILE_DELAY_MS = 2000;
const MAX_UPLOAD_RETRIES = 3;
const RETRYABLE_HTTP_STATUS = new Set([429, 500, 502, 503, 504]);
const IA_DOWNLOAD_PREFIX = 'https://archive.org/download/';
const DEFAULT_DB_ID = 'ai-studio-remixuntitled-0d0760a3-b643-46f1-8338-81d53b6611b0';

interface AppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

interface B2Session {
  accountId: string;
  apiUrl: string;
  downloadUrl: string;
  authorizationToken: string;
  bucketId: string;
  bucketName: string;
}

interface StagedItem {
  courseId: string;
  fileRef: DocumentReference<DocumentData>;
  data: DocumentData;
  storageKey: string;
  url: string;
}

function loadAppletConfig(): AppletConfig {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8')) as AppletConfig;
    }
  } catch {
    // Fallback to env vars / defaults
  }
  return {};
}

function normalizePrivateKey(raw: string): string {
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1);
  }
  return cleaned.replace(/\\n/g, '\n');
}

function encodeKeyPath(key: string): string {
  return key
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isDirectIaUrl(url: string): boolean {
  return /^https:\/\/archive\.org\/download\//i.test((url || '').trim());
}

function isArchiveWorkerProxyUrl(url: string): boolean {
  return /\/f\?t=/i.test((url || '').trim());
}

function extractIaBucketFromUrl(url: string): string | null {
  const match = (url || '').trim().match(/^https:\/\/archive\.org\/download\/([^/]+)\//i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

// Generates randomized, unrelated item identifiers for Internet Archive
function generateRandomBucketName(existingBuckets: Set<string>): string {
  const adjectives = [
    'amber', 'birch', 'cedar', 'coral', 'drift', 'ember', 'flint', 'frost',
    'grove', 'hazel', 'ivory', 'jade', 'linen', 'maple', 'moss', 'ochre',
    'pearl', 'quartz', 'ridge', 'sable', 'slate', 'spruce', 'terra', 'umber',
  ];
  const nouns = [
    'atlas', 'basin', 'binder', 'bundle', 'cabinet', 'folio', 'index', 'ledger',
    'locker', 'manual', 'packet', 'parcel', 'record', 'scroll', 'shelf', 'stack',
    'tablet', 'tome', 'volume', 'archive', 'corpus', 'digest', 'journal', 'notes',
  ];

  for (let attempt = 0; attempt < 25; attempt += 1) {
    const adj = adjectives[Math.floor(Math.random() * adjectives.length)];
    const noun = nouns[Math.floor(Math.random() * nouns.length)];
    const randNum = Math.floor(100000 + Math.random() * 900000);
    const candidate = `${adj}-${noun}-${randNum}`;
    if (!existingBuckets.has(candidate)) {
      return candidate;
    }
  }
  return `item-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

async function authorizeB2(
  keyId: string,
  applicationKey: string,
  preferredBucketName: string,
  preferredBucketId: string
): Promise<B2Session> {
  const basic = Buffer.from(`${keyId}:${applicationKey}`, 'utf8').toString('base64');
  const authRes = await fetch('https://api.backblazeb2.com/b2api/v2/b2_authorize_account', {
    method: 'GET',
    headers: { Authorization: `Basic ${basic}` },
  });

  if (!authRes.ok) {
    const text = await authRes.text().catch(() => '');
    throw new Error(`B2 authorization failed (HTTP ${authRes.status}): ${text.slice(0, 300)}`);
  }

  const authData = (await authRes.json()) as {
    accountId: string;
    apiUrl: string;
    downloadUrl: string;
    authorizationToken: string;
    allowed?: {
      bucketId?: string | null;
      bucketName?: string | null;
    };
  };

  let bucketId = authData.allowed?.bucketId || '';
  let bucketName = authData.allowed?.bucketName || preferredBucketName || '';

  if (!bucketId || !bucketName) {
    const listRes = await fetch(`${authData.apiUrl}/b2api/v2/b2_list_buckets`, {
      method: 'POST',
      headers: {
        Authorization: authData.authorizationToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        accountId: authData.accountId,
      }),
    });

    if (!listRes.ok) {
      const text = await listRes.text().catch(() => '');
      throw new Error(`B2 list buckets failed (HTTP ${listRes.status}): ${text.slice(0, 300)}`);
    }

    const listData = (await listRes.json()) as {
      buckets?: Array<{ bucketId: string; bucketName: string }>;
    };
    const buckets = listData.buckets || [];
    const matched =
      buckets.find(
        (b) =>
          preferredBucketName &&
          b.bucketName.toLowerCase() === preferredBucketName.toLowerCase()
      ) ||
      buckets.find(
        (b) =>
          preferredBucketId &&
          (b.bucketId === preferredBucketId ||
            b.bucketName.toLowerCase() === preferredBucketId.toLowerCase())
      ) ||
      (buckets.length === 1 ? buckets[0] : undefined);

    if (!matched) {
      throw new Error(
        `Could not resolve B2 bucket (name="${preferredBucketName}", id="${preferredBucketId}").`
      );
    }
    bucketId = matched.bucketId;
    bucketName = matched.bucketName;
  }

  return {
    accountId: authData.accountId,
    apiUrl: authData.apiUrl,
    downloadUrl: authData.downloadUrl,
    authorizationToken: authData.authorizationToken,
    bucketId,
    bucketName,
  };
}

async function openB2DownloadStream(
  session: B2Session,
  storageKey: string
): Promise<{
  response: Response;
  contentLength: number;
  contentType: string;
}> {
  const downloadEndpoint = `${session.downloadUrl}/file/${encodeURIComponent(session.bucketName)}/${encodeKeyPath(storageKey)}`;
  const res = await fetch(downloadEndpoint, {
    method: 'GET',
    headers: {
      Authorization: session.authorizationToken,
      'Accept-Encoding': 'identity',
    },
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    const err = new Error(
      `B2 download failed for "${storageKey}" (HTTP ${res.status}): ${errText.slice(0, 240)}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const lenHeader = Number(res.headers.get('Content-Length') || res.headers.get('X-Bz-Content-Length') || '0');
  const contentLength = Number.isFinite(lenHeader) && lenHeader > 0 ? lenHeader : 0;
  const contentType = res.headers.get('Content-Type') || 'application/octet-stream';
  return { response: res, contentLength, contentType };
}

async function purgeB2File(session: B2Session, storageKey: string): Promise<number> {
  const cleanKey = storageKey.replace(/^\/+/, '');
  const listRes = await fetch(`${session.apiUrl}/b2api/v2/b2_list_file_versions`, {
    method: 'POST',
    headers: {
      Authorization: session.authorizationToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      bucketId: session.bucketId,
      prefix: cleanKey,
      startFileName: cleanKey,
      maxFileCount: 100,
    }),
  });

  if (!listRes.ok) {
    const text = await listRes.text().catch(() => '');
    throw new Error(`B2 list versions failed for "${cleanKey}" (HTTP ${listRes.status}): ${text.slice(0, 240)}`);
  }

  const data = (await listRes.json()) as {
    files?: Array<{ fileId: string; fileName: string }>;
  };
  const matches = (data.files || []).filter((f) => f.fileName === cleanKey);
  let deleted = 0;

  for (const version of matches) {
    const delRes = await fetch(`${session.apiUrl}/b2api/v2/b2_delete_file_version`, {
      method: 'POST',
      headers: {
        Authorization: session.authorizationToken,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fileId: version.fileId,
        fileName: version.fileName,
      }),
    });
    if (delRes.ok) {
      deleted += 1;
    } else if (delRes.status !== 404) {
      const text = await delRes.text().catch(() => '');
      console.warn(
        `[ArchivalSweep] Warning: failed to delete B2 version ${version.fileId} (HTTP ${delRes.status}): ${text.slice(0, 200)}`
      );
    }
  }

  return deleted;
}

async function uploadStreamToIaWithRetry(params: {
  session: B2Session;
  storageKey: string;
  targetBucket: string;
  iaAccessKey: string;
  iaSecretKey: string;
  fallbackContentType: string;
}): Promise<{ iaUrl: string; size: number }> {
  const { session, storageKey, targetBucket, iaAccessKey, iaSecretKey, fallbackContentType } = params;
  const iaS3Url = `https://s3.us.archive.org/${encodeURIComponent(targetBucket)}/${encodeKeyPath(storageKey)}`;
  const iaPublicUrl = `${IA_DOWNLOAD_PREFIX}${encodeURIComponent(targetBucket)}/${encodeKeyPath(storageKey)}`;

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_UPLOAD_RETRIES; attempt += 1) {
    const { response: b2Res, contentLength, contentType } = await openB2DownloadStream(session, storageKey);
    const putHeaders: Record<string, string> = {
      Authorization: `LOW ${iaAccessKey}:${iaSecretKey}`,
      'Content-Type': fallbackContentType || contentType || 'application/octet-stream',
      'x-amz-auto-make-bucket': '1',
      'x-archive-meta-collection': 'opensource_media',
      'x-archive-meta-mediatype': 'data',
      'x-archive-meta-noindex': 'true',
      'x-archive-queue-derive': '0',
    };
    if (contentLength > 0) {
      putHeaders['Content-Length'] = String(contentLength);
      putHeaders['x-archive-size-hint'] = String(contentLength);
    }

    const requestInit: RequestInit & { duplex: 'half' } = {
      method: 'PUT',
      headers: putHeaders,
      body: b2Res.body,
      duplex: 'half',
    };

    const iaRes = await fetch(iaS3Url, requestInit);
    if (iaRes.ok) {
      return { iaUrl: iaPublicUrl, size: contentLength };
    }

    const errBody = await iaRes.text().catch(() => '');
    const codeMatch = errBody.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
    const msgMatch = errBody.match(/<Message>([^<]+)<\/Message>/i)?.[1]?.trim();
    const detail = codeMatch || msgMatch
      ? `${codeMatch || ''}${codeMatch && msgMatch ? ': ' : ''}${msgMatch || ''}`
      : errBody.slice(0, 200);
    lastError = new Error(`IA upload failed (HTTP ${iaRes.status}${detail ? ` - ${detail}` : ''}).`);

    if (!RETRYABLE_HTTP_STATUS.has(iaRes.status) || attempt === MAX_UPLOAD_RETRIES) {
      throw lastError;
    }

    const backoffMs = 4000 * attempt * attempt;
    console.warn(
      `[ArchivalSweep] IA returned HTTP ${iaRes.status} for "${storageKey}" (attempt ${attempt}/${MAX_UPLOAD_RETRIES}). Backing off ${backoffMs}ms...`
    );
    await sleep(backoffMs);
  }

  throw lastError || new Error(`IA upload failed for "${storageKey}".`);
}

function urlMatchesStorageKey(candidateUrl: unknown, oldUrl: string, storageKey: string): boolean {
  if (typeof candidateUrl !== 'string' || !candidateUrl.trim()) return false;
  const trimmed = candidateUrl.trim();
  if (oldUrl && trimmed === oldUrl) return true;
  if (!storageKey) return false;
  const encodedKey = encodeURIComponent(storageKey);
  return trimmed.includes(`key=${encodedKey}`) || trimmed.includes(`key=${storageKey}`);
}

async function updateCourseReferences(
  db: Firestore,
  courseId: string,
  oldUrl: string,
  storageKey: string,
  newIaUrl: string
): Promise<void> {
  const courseRef = db.collection('courses').doc(courseId);
  const courseDoc = await courseRef.get().catch(() => null);
  if (courseDoc?.exists) {
    const cData = courseDoc.data() || {};
    const updates: Record<string, unknown> = {};
    if (urlMatchesStorageKey(cData.previewVideoUrl, oldUrl, storageKey)) {
      updates.previewVideoUrl = newIaUrl;
    }
    if (urlMatchesStorageKey(cData.assetUrl, oldUrl, storageKey)) {
      updates.assetUrl = newIaUrl;
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = FieldValue.serverTimestamp();
      await courseRef.update(updates);
    }
  }

  const lessonsSnap = await courseRef.collection('lessons').get().catch(() => null);
  if (!lessonsSnap) return;
  for (const lessonDoc of lessonsSnap.docs) {
    const lData = lessonDoc.data() || {};
    const updates: Record<string, unknown> = {};
    if (urlMatchesStorageKey(lData.mediaUrl, oldUrl, storageKey)) {
      updates.mediaUrl = newIaUrl;
    }
    if (urlMatchesStorageKey(lData.altMediaUrl, oldUrl, storageKey)) {
      updates.altMediaUrl = newIaUrl;
    }
    if (Array.isArray(lData.assets)) {
      let changed = false;
      const nextAssets = lData.assets.map((asset: Record<string, unknown>) => {
        if (asset && urlMatchesStorageKey(asset.url, oldUrl, storageKey)) {
          changed = true;
          return { ...asset, url: newIaUrl };
        }
        return asset;
      });
      if (changed) {
        updates.assets = nextAssets;
      }
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = FieldValue.serverTimestamp();
      await lessonDoc.ref.update(updates);
    }
  }
}

async function runSweep() {
  console.log('[ArchivalSweep] Initializing Firebase Admin for overnight sweep...');
  const appletConfig = loadAppletConfig();

  const projectId = (process.env.FIREBASE_PROJECT_ID || appletConfig.projectId || '').trim();
  const databaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    appletConfig.firestoreDatabaseId ||
    DEFAULT_DB_ID
  ).trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = process.env.FIREBASE_PRIVATE_KEY
    ? normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY)
    : '';
  const forceAll = String(process.env.FORCE_ALL || 'false').toLowerCase() === 'true';

  if (!projectId || !clientEmail || !privateKey) {
    console.error(
      '[ArchivalSweep] Missing Firebase Admin secrets (FIREBASE_ID, FIREBASE_EMAIL, FIREBASE_KEY).'
    );
    process.exit(1);
  }

  const app =
    getApps().length === 0
      ? initializeApp({
          credential: cert({ projectId, clientEmail, privateKey }),
          projectId,
        })
      : getApp();

  const db =
    databaseId && databaseId !== '(default)'
      ? getFirestore(app, databaseId)
      : getFirestore(app);

  console.log(`[ArchivalSweep] Connected to project "${projectId}", database "${databaseId || '(default)'}".`);
  console.log(`[ArchivalSweep] Scanning courses for staged private files (forceAll=${forceAll})...`);

  const coursesSnap = await db.collection('courses').get();
  const stagedFiles: StagedItem[] = [];
  const bucketCounts = new Map<string, number>();

  for (const courseDoc of coursesSnap.docs) {
    const courseId = courseDoc.id;
    const filesSnap = await courseDoc.ref.collection('privateFiles').get();

    for (const fileDoc of filesSnap.docs) {
      const data = fileDoc.data() || {};
      const url = typeof data.url === 'string' ? data.url.trim() : '';
      const storageKey = typeof data.storageKey === 'string' ? data.storageKey.trim() : '';
      const releaseTag = typeof data.releaseTag === 'string' ? data.releaseTag.trim().toLowerCase() : '';

      if (isDirectIaUrl(url)) {
        const existingBucket = extractIaBucketFromUrl(url);
        if (existingBucket) {
          bucketCounts.set(existingBucket, (bucketCounts.get(existingBucket) || 0) + 1);
        }
        continue;
      }

      if (!storageKey || !url) continue;

      const isStagedTag = releaseTag === 'server' || releaseTag === 'staged' || releaseTag === 'b2';
      if (!forceAll && !isStagedTag) continue;

      if (isArchiveWorkerProxyUrl(url) && !forceAll) {
        continue;
      }

      stagedFiles.push({
        courseId,
        fileRef: fileDoc.ref,
        data,
        storageKey,
        url,
      });
    }
  }

  console.log(
    `[ArchivalSweep] Scanned ${coursesSnap.size} courses. Found ${stagedFiles.length} staged B2 file(s).`
  );

  if (stagedFiles.length === 0) {
    console.log('[ArchivalSweep] Nothing to migrate. Sweep complete.');
    return;
  }

  const b2KeyId = (process.env.B2_KEY_ID || '').trim();
  const b2AppKey = (process.env.B2_APPLICATION_KEY || process.env.ACCESS || '').trim();
  const b2BucketName = (process.env.B2_BUCKET_NAME || process.env.B2_BUCKET || '').trim();
  const b2BucketId = (process.env.B2_BUCKET_ID || '').trim();
  const iaAccessKey = (process.env.IA_ACCESS_KEY || '').trim();
  const iaSecretKey = (process.env.IA_SECRET_KEY || '').trim();

  const missing: string[] = [];
  if (!b2KeyId) missing.push('B2_KEY_ID');
  if (!b2AppKey) missing.push('B2_KEY');
  if (!b2BucketName && !b2BucketId) missing.push('B2_BUCKET_NAME / B2_BUCKET_ID');
  if (!iaAccessKey) missing.push('IA_ACCESS_KEY');
  if (!iaSecretKey) missing.push('IA_SECRET_KEY');

  if (missing.length > 0) {
    console.error(`[ArchivalSweep] Missing required secrets for migration: ${missing.join(', ')}`);
    process.exit(1);
  }

  const b2Session = await authorizeB2(b2KeyId, b2AppKey, b2BucketName, b2BucketId);
  console.log(`[ArchivalSweep] Authorized B2 bucket "${b2Session.bucketName}".`);

  // Pick an existing non-full dynamic bucket if available, otherwise generate a new unrelated one
  const knownBuckets = new Set<string>(bucketCounts.keys());
  let targetBucket = (process.env.IA_BUCKET || '').trim();
  let filesInCurrentBucket = targetBucket ? bucketCounts.get(targetBucket) || 0 : 0;

  if (!targetBucket || filesInCurrentBucket >= MAX_FILES_PER_BUCKET) {
    const reusable = Array.from(bucketCounts.entries()).find(
      ([, count]) => count > 0 && count < MAX_FILES_PER_BUCKET
    );
    if (reusable) {
      [targetBucket, filesInCurrentBucket] = reusable;
      console.log(
        `[ArchivalSweep] Reusing active IA bucket "${targetBucket}" (${filesInCurrentBucket}/${MAX_FILES_PER_BUCKET}).`
      );
    } else {
      targetBucket = generateRandomBucketName(knownBuckets);
      knownBuckets.add(targetBucket);
      filesInCurrentBucket = 0;
      console.log(
        `[ArchivalSweep] Generated new unrelated IA bucket "${targetBucket}".`
      );
    }
  }

  let migratedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < stagedFiles.length; i += 1) {
    const item = stagedFiles[i];

    if (filesInCurrentBucket >= MAX_FILES_PER_BUCKET) {
      targetBucket = generateRandomBucketName(knownBuckets);
      knownBuckets.add(targetBucket);
      filesInCurrentBucket = 0;
      console.log(
        `[ArchivalSweep] Reached ${MAX_FILES_PER_BUCKET} files limit. Rotating to new unrelated IA bucket "${targetBucket}".`
      );
    }

    console.log(
      `[ArchivalSweep] [${i + 1}/${stagedFiles.length}] Migrating "${item.storageKey}" -> IA bucket "${targetBucket}" (${filesInCurrentBucket + 1}/${MAX_FILES_PER_BUCKET})...`
    );

    try {
      const fallbackContentType =
        typeof item.data.contentType === 'string' && item.data.contentType.trim()
          ? item.data.contentType.trim()
          : 'application/octet-stream';

      const { iaUrl } = await uploadStreamToIaWithRetry({
        session: b2Session,
        storageKey: item.storageKey,
        targetBucket,
        iaAccessKey,
        iaSecretKey,
        fallbackContentType,
      });

      // Atomic Firestore cutover (preserve exact allowed schema keys)
      await item.fileRef.update({
        releaseTag: 'archive',
        url: iaUrl,
        updatedAt: FieldValue.serverTimestamp(),
      });

      await updateCourseReferences(db, item.courseId, item.url, item.storageKey, iaUrl);

      // Purge temporary staging copy from Backblaze B2 after IA + Firestore cutover succeed
      const deletedVersions = await purgeB2File(b2Session, item.storageKey);
      console.log(
        `[ArchivalSweep] Archived "${item.storageKey}" -> ${iaUrl} (purged ${deletedVersions} B2 version(s)).`
      );

      migratedCount += 1;
      filesInCurrentBucket += 1;
      bucketCounts.set(targetBucket, filesInCurrentBucket);
    } catch (err) {
      const status = (err as Error & { status?: number })?.status;
      if (status === 404) {
        skippedCount += 1;
        console.warn(
          `[ArchivalSweep] Skipping "${item.storageKey}" — not found in B2 staging bucket.`
        );
      } else {
        failedCount += 1;
        console.error(`[ArchivalSweep] Failed to migrate "${item.storageKey}":`, err);
      }
    }

    if (i < stagedFiles.length - 1) {
      await sleep(INTER_FILE_DELAY_MS);
    }
  }

  console.log(
    `[ArchivalSweep] Sweep finished. Migrated: ${migratedCount}, Skipped: ${skippedCount}, Failed: ${failedCount}.`
  );

  if (failedCount > 0) {
    process.exit(1);
  }
}

runSweep().catch((err) => {
  console.error('[ArchivalSweep] Fatal error during overnight sweep:', err);
  process.exit(1);
});
