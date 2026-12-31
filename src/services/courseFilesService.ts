import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { getPrivateCourseConfig, getSkillSwapConfig, isConfiguredValue } from '@/src/lib/appConfig';
import { renderCertificatePngBlob } from '@/src/lib/certificatePdf';
import type { Certificate } from '@/src/types';

export type CoursePrivateFileKind = 'zip' | 'pdf' | 'video' | 'audio' | 'document' | 'image';
export type PublicSkillswpaAssetKind = 'thumbnail' | 'avatar' | 'certificate';

export interface CoursePrivateFileSummary {
  id: number;
  name: string;
  displayName: string;
  size: number;
  contentType: string;
  kind: CoursePrivateFileKind;
  createdAt: string;
  updatedAt: string;
  releaseTag: string;
  url: string;
  serverLabel?: 'Server 1' | 'Server 2';
}

export interface CourseStorageStatusResponse {
  ok: boolean;
  tokenConfigured: boolean;
  privateRepoConfigured: boolean;
  ready: boolean;
}

export interface CourseFilesListResponse {
  ok: boolean;
  configured: boolean;
  courseId: string;
  courseExists?: boolean;
  canUpload?: boolean;
  canDelete?: boolean;
  canManage: boolean;
  canDownload: boolean;
  hasPurchased: boolean;
  locked: boolean;
  fileCount: number;
  files: CoursePrivateFileSummary[];
}

export interface CourseDownloadAuthResponse {
  ok: true;
  downloadUrl?: string;
  blobUrl?: string;
  filename: string;
  contentType: string;
  size: number;
}

export class CourseFilesApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function toAsciiHeader(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, '').trim();
}

function getCourseFilesUrl(endpointPath: string): string {
  const cfg = getPrivateCourseConfig();
  const skillCfg = getSkillSwapConfig();

  if (isConfiguredValue(cfg.vercelApiBaseUrl)) {
    const base = cfg.vercelApiBaseUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  if (isConfiguredValue(skillCfg.renderServerUrl)) {
    const base = skillCfg.renderServerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  return endpointPath;
}

/**
 * Storage server endpoints live on the same-origin app server (/api/tigris/*).
 */
function getVideoServerUrl(endpointPath: string): string {
  const cfg = getPrivateCourseConfig();
  if (isConfiguredValue(cfg.vercelApiBaseUrl)) {
    const base = cfg.vercelApiBaseUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  return endpointPath;
}

export function getUploadSizeLimitInfo(): {
  maxBytes: number;
  maxMb: number;
  maxLabel: string;
  isCustomServer: boolean;
} {
  const cfg = getPrivateCourseConfig();
  const skillCfg = getSkillSwapConfig();
  const isCustomServer =
    (isConfiguredValue(cfg.vercelApiBaseUrl) && /^https?:\/\//i.test(cfg.vercelApiBaseUrl.trim())) ||
    (isConfiguredValue(skillCfg.renderServerUrl) && /^https?:\/\//i.test(skillCfg.renderServerUrl.trim()));

  return { maxBytes: 5 * 1024 * 1024 * 1024, maxMb: 5120, maxLabel: '5 GB', isCustomServer };
}

export interface UploadProgressInfo {
  pct: number;
  loadedBytes: number;
  totalBytes: number;
  bytesPerSec: number;
  etaSeconds: number | null;
}

export function formatUploadStatsLabel(info: UploadProgressInfo | null): string {
  if (!info || info.totalBytes <= 0) return '';
  const loadedMb = (info.loadedBytes / (1024 * 1024)).toFixed(1);
  const totalMb = (info.totalBytes / (1024 * 1024)).toFixed(1);
  const parts = [`${loadedMb} / ${totalMb} MB`];
  if (info.bytesPerSec > 0) {
    parts.push(`${(info.bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`);
  }
  if (info.etaSeconds !== null && info.etaSeconds > 0 && info.pct < 99) {
    if (info.etaSeconds < 60) {
      parts.push(`~${Math.ceil(info.etaSeconds)}s left`);
    } else {
      const mins = Math.floor(info.etaSeconds / 60);
      const secs = Math.ceil(info.etaSeconds % 60);
      parts.push(`~${mins}m ${secs}s left`);
    }
  }
  return parts.join(' · ');
}

interface TigrisPresignUploadResponse {
  ok: true;
  provider?: 'b2' | 'archive';
  bucket: string;
  key: string;
  filename: string;
  contentType: string;
  size: number;
  expiresIn: number;
  uploadUrl: string;
  accessUrl: string;
}

interface TigrisMultipartPartUrl {
  partNumber: number;
  uploadUrl: string;
}

interface TigrisMultipartInitResponse {
  ok: true;
  bucket: string;
  key: string;
  uploadId: string;
  partSize: number;
  partCount: number;
  filename: string;
  contentType: string;
  size: number;
  expiresIn: number;
  partUrls: TigrisMultipartPartUrl[];
  singlePutUrl?: string;
  accessUrl: string;
}

const MULTIPART_THRESHOLD_BYTES = 8 * 1024 * 1024; // Parallel multipart for videos > 8 MB
const HIGH_CONCURRENCY_THRESHOLD_BYTES = 40 * 1024 * 1024; // 6 parallel streams for >= 40 MB
const MAX_PART_RETRIES = 3;

function sendXhrPutRaw(params: {
  url: string;
  file: Blob;
  contentType: string;
  method?: 'PUT' | 'POST';
  authToken?: string;
  onProgress?: (pct: number) => void;
  onProgressDetail?: (info: UploadProgressInfo) => void;
}): Promise<{ etag: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const startedAt = performance.now();
    const totalBytes = params.file.size;
    xhr.open(params.method || 'PUT', params.url);
    if (params.authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${toAsciiHeader(params.authToken)}`);
    }
    xhr.setRequestHeader('Content-Type', toAsciiHeader(params.contentType) || 'application/octet-stream');
    params.onProgress?.(4);
    params.onProgressDetail?.({ pct: 4, loadedBytes: 0, totalBytes, bytesPerSec: 0, etaSeconds: null });

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(5, Math.min(96, Math.round((evt.loaded / evt.total) * 96)));
        const elapsedSec = Math.max(0.15, (performance.now() - startedAt) / 1000);
        const bytesPerSec = evt.loaded / elapsedSec;
        const etaSeconds = bytesPerSec > 0 ? Math.max(0, (evt.total - evt.loaded) / bytesPerSec) : null;
        params.onProgress?.(pct);
        params.onProgressDetail?.({
          pct,
          loadedBytes: evt.loaded,
          totalBytes: evt.total,
          bytesPerSec,
          etaSeconds,
        });
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        params.onProgressDetail?.({
          pct: 100,
          loadedBytes: totalBytes,
          totalBytes,
          bytesPerSec: totalBytes / Math.max(0.15, (performance.now() - startedAt) / 1000),
          etaSeconds: 0,
        });
        let etag = (xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '').trim();
        if (!etag && params.authToken && xhr.responseText) {
          try {
            const parsed = JSON.parse(xhr.responseText) as { etag?: string };
            etag = (parsed?.etag || '').trim();
          } catch {
            // Ignore non-JSON body
          }
        }
        resolve({ etag });
        return;
      }
      if (xhr.status === 413 && params.authToken) {
        reject(
          new CourseFilesApiError(
            413,
            'Direct browser upload was blocked by storage CORS rules (allow S3 PUT and expose ETag on the bucket).',
            'SERVER_UPLOAD_CORS_413'
          )
        );
        return;
      }
      let detailMsg = `Video upload to server failed (HTTP ${xhr.status}).`;
      if (xhr.responseText) {
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          if (parsed?.error) detailMsg = parsed.error;
        } catch {
          const xmlMsg = xhr.responseText.match(/<Message>([^<]+)<\/Message>/i)?.[1]?.trim();
          const xmlCode = xhr.responseText.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
          if (xmlCode || xmlMsg) {
            detailMsg = `Video upload to server failed (HTTP ${xhr.status}: ${xmlCode || xmlMsg}).`;
          }
        }
      }
      reject(
        new CourseFilesApiError(
          xhr.status || 500,
          detailMsg,
          'SERVER_UPLOAD_FAILED'
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new CourseFilesApiError(
          0,
          'Network error uploading video to server. Please check your connection and server CORS settings.',
          'SERVER_UPLOAD_NETWORK'
        )
      );
    };

    xhr.send(params.file);
  });
}

function uploadPartWithXhr(params: {
  url: string;
  chunk: Blob;
  contentType: string;
  method?: 'PUT' | 'POST';
  authToken?: string;
  onBytes: (loaded: number) => void;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(params.method || 'PUT', params.url);
    if (params.authToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${toAsciiHeader(params.authToken)}`);
    }
    xhr.setRequestHeader('Content-Type', toAsciiHeader(params.contentType) || 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        params.onBytes(Math.min(params.chunk.size, evt.loaded));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onBytes(params.chunk.size);
        let etag = (xhr.getResponseHeader('ETag') || xhr.getResponseHeader('etag') || '').trim();
        if (!etag && params.authToken && xhr.responseText) {
          try {
            const parsed = JSON.parse(xhr.responseText) as { etag?: string };
            etag = (parsed?.etag || '').trim();
          } catch {
            // Ignore non-JSON body
          }
        }
        resolve(etag);
        return;
      }
      if (xhr.status === 413 && params.authToken) {
        reject(
          new CourseFilesApiError(
            413,
            'Direct browser upload was blocked by storage CORS rules (allow S3 PUT and expose ETag on the bucket).',
            'SERVER_UPLOAD_CORS_413'
          )
        );
        return;
      }
      let detailMsg = `Video part upload failed (HTTP ${xhr.status}).`;
      if (xhr.responseText) {
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          if (parsed?.error) detailMsg = parsed.error;
        } catch {
          const xmlMsg = xhr.responseText.match(/<Message>([^<]+)<\/Message>/i)?.[1]?.trim();
          const xmlCode = xhr.responseText.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
          if (xmlCode || xmlMsg) {
            detailMsg = `Video part upload failed (HTTP ${xhr.status}: ${xmlCode || xmlMsg}).`;
          }
        }
      }
      reject(
        new CourseFilesApiError(
          xhr.status || 500,
          detailMsg,
          'SERVER_UPLOAD_FAILED'
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new CourseFilesApiError(
          0,
          'Network error while uploading video chunk.',
          'SERVER_UPLOAD_NETWORK'
        )
      );
    };

    xhr.send(params.chunk);
  });
}

async function runParallelMultipartUpload(params: {
  token: string;
  init: TigrisMultipartInitResponse;
  file: Blob;
  onProgress?: (pct: number) => void;
  onProgressDetail?: (info: UploadProgressInfo) => void;
}): Promise<TigrisPresignUploadResponse> {
  const { token, init, file, onProgress, onProgressDetail } = params;
  const totalBytes = file.size;
  const partUrlMap = new Map<number, string>();
  for (const p of init.partUrls) {
    partUrlMap.set(p.partNumber, p.uploadUrl);
  }

  const abortBestEffort = () => {
    void fetch(getVideoServerUrl('/api/tigris/multipart'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'abort',
        key: init.key,
        uploadId: init.uploadId,
      }),
    }).catch(() => {});
  };

  let signBatchPromise: Promise<void> | null = null;
  const ensurePartUrl = async (partNumber: number): Promise<string> => {
    const existing = partUrlMap.get(partNumber);
    if (existing) return existing;

    if (!signBatchPromise) {
      const missing: number[] = [];
      for (let p = partNumber; p <= init.partCount && missing.length < 64; p += 1) {
        if (!partUrlMap.has(p)) missing.push(p);
      }
      signBatchPromise = fetch(getVideoServerUrl('/api/tigris/multipart'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'sign-parts',
          key: init.key,
          uploadId: init.uploadId,
          partNumbers: missing,
        }),
      })
        .then(async (res) => {
          if (!res.ok) throw await parseErrorResponse(res, 'Unable to prepare next video chunks.');
          const data = (await res.json()) as { partUrls?: TigrisMultipartPartUrl[] };
          for (const item of data.partUrls || []) {
            partUrlMap.set(item.partNumber, item.uploadUrl);
          }
        })
        .finally(() => {
          signBatchPromise = null;
        });
    }
    await signBatchPromise;
    const url = partUrlMap.get(partNumber);
    if (!url) {
      throw new CourseFilesApiError(500, 'Missing upload link for video chunk.', 'SERVER_UPLOAD_FAILED');
    }
    return url;
  };

  const partLoaded = new Float64Array(init.partCount);
  const completedParts: Array<{ partNumber: number; etag: string }> = [];
  const startedAt = performance.now();
  let lastEmitAt = 0;

  const emitProgress = (force = false, capPct = 95) => {
    const now = performance.now();
    if (!force && now - lastEmitAt < 80) return;
    lastEmitAt = now;
    let loadedBytes = 0;
    for (let i = 0; i < partLoaded.length; i += 1) {
      loadedBytes += partLoaded[i];
    }
    const ratio = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : 0;
    const pct = Math.max(4, Math.min(capPct, Math.round(ratio * capPct)));
    const elapsedSec = Math.max(0.2, (now - startedAt) / 1000);
    const bytesPerSec = loadedBytes / elapsedSec;
    const etaSeconds = bytesPerSec > 0 ? Math.max(0, (totalBytes - loadedBytes) / bytesPerSec) : null;
    onProgress?.(pct);
    onProgressDetail?.({ pct, loadedBytes, totalBytes, bytesPerSec, etaSeconds });
  };

  const concurrency = Math.min(
    init.partCount,
    totalBytes >= HIGH_CONCURRENCY_THRESHOLD_BYTES ? 6 : 4
  );

  let nextPartNumber = 1;
  let fatalError: unknown = null;
  let missingEtag = false;
  let useServerProxy = false;

  const worker = async () => {
    while (!fatalError) {
      const partNumber = nextPartNumber;
      if (partNumber > init.partCount) return;
      nextPartNumber += 1;

      const start = (partNumber - 1) * init.partSize;
      const end = Math.min(totalBytes, start + init.partSize);
      const chunk = file.slice(start, end);

      let lastErr: unknown = null;
      let uploadedEtag = '';
      let succeeded = false;

      for (let attempt = 1; attempt <= MAX_PART_RETRIES; attempt += 1) {
        if (fatalError) return;
        try {
          partLoaded[partNumber - 1] = 0;
          if (useServerProxy) {
            const proxyUrl = getVideoServerUrl(
              `/api/tigris/proxy-upload?key=${encodeURIComponent(init.key)}&uploadId=${encodeURIComponent(init.uploadId)}&partNumber=${partNumber}`
            );
            uploadedEtag = await uploadPartWithXhr({
              url: proxyUrl,
              method: 'POST',
              authToken: token,
              chunk,
              contentType: init.contentType || file.type || 'video/mp4',
              onBytes: (bytes) => {
                partLoaded[partNumber - 1] = bytes;
                emitProgress(false);
              },
            });
          } else {
            const uploadUrl = await ensurePartUrl(partNumber);
            uploadedEtag = await uploadPartWithXhr({
              url: uploadUrl,
              chunk,
              contentType: init.contentType || file.type || 'video/mp4',
              onBytes: (bytes) => {
                partLoaded[partNumber - 1] = bytes;
                emitProgress(false);
              },
            });
          }
          succeeded = true;
          break;
        } catch (err) {
          lastErr = err;
          partLoaded[partNumber - 1] = 0;
          if (err instanceof CourseFilesApiError && err.code === 'SERVER_UPLOAD_CORS_413') {
            break;
          }
          if (err instanceof CourseFilesApiError && err.code === 'SERVER_UPLOAD_NETWORK' && !useServerProxy) {
            useServerProxy = true;
            continue;
          }
          if (attempt < MAX_PART_RETRIES) {
            await new Promise((r) => setTimeout(r, 350 * attempt * attempt));
          }
        }
      }

      if (!succeeded) {
        fatalError = lastErr || new Error('Video chunk upload failed.');
        return;
      }

      if (!uploadedEtag) {
        missingEtag = true;
        fatalError = new CourseFilesApiError(0, 'Missing ETag header.', 'MISSING_ETAG');
        return;
      }

      completedParts.push({ partNumber, etag: uploadedEtag });
      emitProgress(true);
    }
  };

  try {
    emitProgress(true);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    if (fatalError) {
      throw fatalError;
    }

    onProgress?.(97);
    const completeRes = await fetch(getVideoServerUrl('/api/tigris/multipart'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'complete',
        key: init.key,
        uploadId: init.uploadId,
        parts: completedParts,
      }),
    });
    if (!completeRes.ok) {
      throw await parseErrorResponse(completeRes, 'Unable to finalize video upload on server.');
    }

    const done = (await completeRes.json()) as { accessUrl?: string; filename?: string };
    onProgress?.(100);
    onProgressDetail?.({
      pct: 100,
      loadedBytes: totalBytes,
      totalBytes,
      bytesPerSec: totalBytes / Math.max(0.2, (performance.now() - startedAt) / 1000),
      etaSeconds: 0,
    });

    return {
      ok: true,
      bucket: init.bucket,
      key: init.key,
      filename: done.filename || init.filename,
      contentType: init.contentType,
      size: init.size,
      expiresIn: init.expiresIn,
      uploadUrl: '',
      accessUrl: done.accessUrl || init.accessUrl,
    };
  } catch (err) {
    abortBestEffort();
    if (missingEtag && init.singlePutUrl) {
      // Bucket CORS didn't expose ETag: fall back seamlessly to single direct PUT using the URL from init.
      await sendXhrPutRaw({
        url: init.singlePutUrl,
        file,
        contentType: init.contentType || file.type || 'video/mp4',
        onProgress,
        onProgressDetail,
      });
      return {
        ok: true,
        bucket: init.bucket,
        key: init.key,
        filename: init.filename,
        contentType: init.contentType,
        size: init.size,
        expiresIn: init.expiresIn,
        uploadUrl: init.singlePutUrl,
        accessUrl: init.accessUrl,
      };
    }
    throw err;
  }
}

async function isArchiveProviderActive(): Promise<boolean> {
  try {
    const token = auth?.currentUser ? await getFirebaseAuthToken() : '';
    if (token) {
      const res = await fetch(getVideoServerUrl('/api/tigris/status'), {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          provider?: string;
          archiveReady?: boolean;
          b2Configured?: boolean;
        };
        if (data.provider === 'b2') return false;
        if (data.archiveReady === false && data.b2Configured) return false;
        return true;
      }
    }
  } catch {
    // Fall back to Firestore config check below
  }

  if (!db) return true;
  try {
    const snap = await getDoc(doc(db, 'platformSettings', 'videoServer'));
    if (!snap.exists()) return true;
    return String(snap.data()?.provider || 'archive').toLowerCase() !== 'b2';
  } catch {
    return true;
  }
}

async function uploadAnyFileToArchive(params: {
  purpose: 'skill_demo' | 'course_file' | 'swap_video' | 'thumbnail' | 'avatar' | 'certificate';
  courseId?: string;
  conversationId?: string;
  certificateCode?: string;
  file: Blob;
  filename: string;
  onProgress?: (pct: number) => void;
  onProgressDetail?: (info: UploadProgressInfo) => void;
}): Promise<TigrisPresignUploadResponse> {
  const token = await getFirebaseAuthToken();
  const contentType = params.file.type || 'application/octet-stream';

  const res = await fetch(getVideoServerUrl('/api/tigris/presign-upload'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      purpose: params.purpose,
      courseId: params.courseId || undefined,
      conversationId: params.conversationId || undefined,
      certificateCode: params.certificateCode || undefined,
      filename: params.filename,
      contentType,
      size: params.file.size,
    }),
  });

  if (res.status === 503) {
    throw await parseErrorResponse(
      res,
      'Internet Archive Cloudflare Worker proxy is not configured yet.'
    );
  }
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to initialize upload to Internet Archive proxy.');
  }

  const presign = (await res.json()) as TigrisPresignUploadResponse;
  if (!presign?.uploadUrl || !presign?.key) {
    throw new CourseFilesApiError(
      502,
      'Storage server did not return a valid Cloudflare Worker upload URL.',
      'ARCHIVE_INVALID_RESPONSE'
    );
  }

  await sendXhrPutRaw({
    url: presign.uploadUrl,
    method: 'PUT',
    file: params.file,
    contentType: presign.contentType || contentType,
    onProgress: params.onProgress,
    onProgressDetail: params.onProgressDetail,
  });

  return presign;
}

/**
 * Uploads videos directly to the active storage backend (Backblaze B2 or Internet Archive CF Proxy).
 * On Backblaze B2: uses parallel multipart chunks for videos > 8 MB and single presigned PUT for smaller clips.
 * On Internet Archive (CF Proxy): streams directly via an expiring HMAC-signed Worker URL (origin & bucket hidden).
 */
async function uploadVideoToServer(params: {
  purpose: 'skill_demo' | 'course_file' | 'swap_video' | 'thumbnail' | 'avatar' | 'certificate';
  courseId?: string;
  conversationId?: string;
  certificateCode?: string;
  file: Blob;
  filename: string;
  onProgress?: (pct: number) => void;
  onProgressDetail?: (info: UploadProgressInfo) => void;
}): Promise<TigrisPresignUploadResponse> {
  const token = await getFirebaseAuthToken();
  const contentType =
    params.file.type ||
    (params.purpose === 'skill_demo' || params.purpose === 'swap_video'
      ? 'video/mp4'
      : 'application/octet-stream');
  const archiveActive = await isArchiveProviderActive();

  if (archiveActive) {
    try {
      return await uploadAnyFileToArchive(params);
    } catch (archiveErr) {
      console.warn(
        'Internet Archive upload failed or throttled (e.g. HTTP 503), falling back to Backblaze B2:',
        archiveErr
      );
      try {
        return await uploadViaB2(params, token, contentType);
      } catch (b2Err) {
        throw archiveErr;
      }
    }
  }

  return uploadViaB2(params, token, contentType);
}

async function uploadViaB2(
  params: {
    purpose: 'skill_demo' | 'course_file' | 'swap_video' | 'thumbnail' | 'avatar' | 'certificate';
    courseId?: string;
    conversationId?: string;
    certificateCode?: string;
    file: Blob;
    filename: string;
    onProgress?: (pct: number) => void;
    onProgressDetail?: (info: UploadProgressInfo) => void;
  },
  token: string,
  contentType: string
): Promise<TigrisPresignUploadResponse> {
  const supportsMultipart =
    params.purpose === 'skill_demo' ||
    params.purpose === 'course_file' ||
    params.purpose === 'swap_video';

  if (supportsMultipart && params.file.size > MULTIPART_THRESHOLD_BYTES) {
    try {
      const initRes = await fetch(getVideoServerUrl('/api/tigris/multipart'), {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'init',
          purpose: params.purpose,
          courseId: params.courseId || undefined,
          conversationId: params.conversationId || undefined,
          filename: params.filename,
          contentType,
          size: params.file.size,
        }),
      });

      if (initRes.status === 503) {
        throw new CourseFilesApiError(
          503,
          'Video server is not configured yet. Add the ACCESS secret on the server and redeploy.',
          'SERVER_MEDIA_NOT_CONFIGURED'
        );
      }
      if (initRes.ok) {
        const initData = (await initRes.json()) as TigrisMultipartInitResponse;
        if (initData?.uploadId && initData?.key && Array.isArray(initData.partUrls)) {
          return await runParallelMultipartUpload({
            token,
            init: initData,
            file: params.file,
            onProgress: params.onProgress,
            onProgressDetail: params.onProgressDetail,
          });
        }
      } else if (initRes.status === 400 || initRes.status === 401 || initRes.status === 403 || initRes.status === 413) {
        throw await parseErrorResponse(initRes, 'Unable to initialize video upload to server.');
      }
    } catch (err) {
      if (
        err instanceof CourseFilesApiError &&
        (err.code === 'SERVER_MEDIA_NOT_CONFIGURED' ||
          err.status === 400 ||
          err.status === 401 ||
          err.status === 403 ||
          err.status === 413)
      ) {
        throw err;
      }
      // Otherwise fall back seamlessly to single presigned PUT below.
    }
  }

  const res = await fetch(getVideoServerUrl('/api/tigris/presign-upload'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      provider: 'b2',
      purpose: params.purpose,
      courseId: params.courseId || undefined,
      conversationId: params.conversationId || undefined,
      certificateCode: params.certificateCode || undefined,
      filename: params.filename,
      contentType,
      size: params.file.size,
    }),
  });

  if (res.status === 503) {
    throw await parseErrorResponse(
      res,
      'Video server is not configured yet. Add required secrets on the server and redeploy.'
    );
  }
  if (res.status === 404) {
    throw new CourseFilesApiError(
      404,
      'Video upload endpoint is unavailable on this deployment. Please redeploy the server.',
      'SERVER_MEDIA_UNAVAILABLE'
    );
  }
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to initialize video upload to server.');
  }
  const presign = (await res.json()) as TigrisPresignUploadResponse;

  if (!presign?.uploadUrl || !presign?.key) {
    throw new CourseFilesApiError(
      502,
      'Video server did not return a valid upload link.',
      'SERVER_MEDIA_INVALID_RESPONSE'
    );
  }

  try {
    await sendXhrPutRaw({
      url: presign.uploadUrl,
      file: params.file,
      contentType: presign.contentType || contentType,
      onProgress: params.onProgress,
      onProgressDetail: params.onProgressDetail,
    });
  } catch (err) {
    if (err instanceof CourseFilesApiError && err.code === 'SERVER_UPLOAD_NETWORK') {
      await sendXhrPutRaw({
        url: getVideoServerUrl(`/api/tigris/proxy-upload?key=${encodeURIComponent(presign.key)}`),
        method: 'POST',
        authToken: token,
        file: params.file,
        contentType: presign.contentType || contentType,
        onProgress: params.onProgress,
        onProgressDetail: params.onProgressDetail,
      });
    } else {
      throw err;
    }
  }

  return presign;
}

export interface VideoServerTestResponse {
  ok: true;
  activeProvider: 'b2' | 'archive';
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
}

export async function runVideoServerTest(
  target: 'all' | 'active' | 'b2' | 'archive' = 'all'
): Promise<VideoServerTestResponse> {
  const token = await getFirebaseAuthToken();
  const res = await fetch(getVideoServerUrl(`/api/tigris/test?target=${encodeURIComponent(target)}`), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to run storage server diagnostics.');
  }
  return (await res.json()) as VideoServerTestResponse;
}

const verifiedClaimUids = new Set<string>();

async function getFirebaseAuthToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new CourseFilesApiError(401, 'Please sign in with your SkillSwap account first.', 'UNAUTHENTICATED');
  }
  let token = await user.getIdToken(forceRefresh);
  if (!forceRefresh && user.emailVerified && !verifiedClaimUids.has(user.uid)) {
    try {
      const tokenRes = await user.getIdTokenResult();
      if (tokenRes.claims.email_verified) {
        verifiedClaimUids.add(user.uid);
      } else {
        token = await user.getIdToken(true);
        verifiedClaimUids.add(user.uid);
      }
    } catch {
      // Keep existing token if claim check fails
    }
  }
  return token;
}

async function parseErrorResponse(res: Response, fallback: string): Promise<CourseFilesApiError> {
  if (res.status === 413) {
    return new CourseFilesApiError(
      413,
      'The server rejected this file because it exceeds the maximum upload size limit.',
      'PAYLOAD_TOO_LARGE'
    );
  }
  try {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('application/json')) {
      const data = (await res.json()) as { error?: string };
      const msg = data.error || fallback;
      const code = res.status === 503 ? 'STORAGE_NOT_CONFIGURED' : 'API_ERROR';
      return new CourseFilesApiError(res.status, msg, code);
    }
  } catch {
    // Fallback to status text
  }
  return new CourseFilesApiError(res.status, fallback, res.status === 503 ? 'STORAGE_NOT_CONFIGURED' : 'API_ERROR');
}

export async function getPrivateCourseStorageStatus(): Promise<CourseStorageStatusResponse> {
  const token = await getFirebaseAuthToken();
  const res = await fetch(getCourseFilesUrl('/api/course-files/status'), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to check private course storage status.');
  }
  return (await res.json()) as CourseStorageStatusResponse;
}

export async function listPrivateCourseFiles(courseId: string): Promise<CourseFilesListResponse> {
  const token = await getFirebaseAuthToken();
  const res = await fetch(getCourseFilesUrl(`/api/course-files/list?courseId=${encodeURIComponent(courseId)}`), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to load course files.');
  }
  return (await res.json()) as CourseFilesListResponse;
}

function sendXhrBinary(params: {
  url: string;
  method: 'POST' | 'PUT';
  token: string;
  file: Blob;
  headers: Record<string, string>;
  onProgress?: (pct: number) => void;
}): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer: ReturnType<typeof setInterval> | null = null;
    let pct = 4;
    params.onProgress?.(pct);

    const stopTimer = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    xhr.open(params.method, params.url);
    xhr.setRequestHeader('Authorization', `Bearer ${toAsciiHeader(params.token)}`);
    xhr.setRequestHeader('Content-Type', toAsciiHeader(params.file.type || '') || 'application/octet-stream');
    for (const [k, v] of Object.entries(params.headers)) {
      xhr.setRequestHeader(k, v);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        pct = Math.max(5, Math.min(86, Math.round((evt.loaded / evt.total) * 86)));
        params.onProgress?.(pct);
        if (evt.loaded >= evt.total && !timer) {
          timer = setInterval(() => {
            pct = Math.min(96, pct + 2);
            params.onProgress?.(pct);
          }, 350);
        }
      }
    };

    xhr.onload = () => {
      stopTimer();
      if (xhr.status === 413) {
        reject(
          new CourseFilesApiError(
            413,
            'The server rejected this file because it exceeds the maximum upload size limit.',
            'PAYLOAD_TOO_LARGE'
          )
        );
        return;
      }
      try {
        const json = JSON.parse(xhr.responseText || '{}') as Record<string, unknown> & { error?: string };
        if (xhr.status >= 200 && xhr.status < 300) {
          params.onProgress?.(100);
          resolve(json);
        } else {
          const code = xhr.status === 503 ? 'STORAGE_NOT_CONFIGURED' : 'API_ERROR';
          reject(new CourseFilesApiError(xhr.status, json.error || `Upload failed (${xhr.status}).`, code));
        }
      } catch {
        reject(new CourseFilesApiError(xhr.status || 500, `Unexpected server response (${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      stopTimer();
      reject(new CourseFilesApiError(0, 'Network error while transferring course file.'));
    };

    xhr.send(params.file);
  });
}

export async function uploadPrivateCourseFile(
  courseId: string,
  file: File,
  _courseTitle = '',
  onProgress?: (pct: number) => void,
  onProgressDetail?: (info: UploadProgressInfo) => void
): Promise<CoursePrivateFileSummary> {
  const filename = file.name || `course_file_${Date.now()}.bin`;
  const result = await uploadVideoToServer({
    purpose: 'course_file',
    courseId,
    file,
    filename,
    onProgress,
    onProgressDetail,
  });
  const nowIso = new Date().toISOString();
  const releaseTag = result.provider === 'archive' ? 'archive' : 'server';
  return {
    id: Date.now(),
    name: result.key,
    displayName: result.filename,
    size: result.size,
    contentType: result.contentType,
    kind: inferClientKind(result.filename),
    createdAt: nowIso,
    updatedAt: nowIso,
    releaseTag,
    url: result.accessUrl,
    serverLabel: getStorageServerLabel(releaseTag, result.accessUrl),
  };
}

function inferClientKind(filename: string): CoursePrivateFileKind {
  const lower = (filename || '').toLowerCase();
  if (/\.(zip|tgz|gz)$/.test(lower)) return 'zip';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.(mp4|webm|mov|m4v|mkv)$/.test(lower)) return 'video';
  if (/\.(mp3|wav|m4a|ogg)$/.test(lower)) return 'audio';
  if (/\.(png|jpe?g|webp)$/.test(lower)) return 'image';
  return 'document';
}

export async function uploadSkillDemoVideo(
  uid: string,
  file: File,
  onProgress?: (pct: number) => void,
  onProgressDetail?: (info: UploadProgressInfo) => void
): Promise<CoursePrivateFileSummary> {
  if (!/\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name || '')) {
    throw new CourseFilesApiError(
      400,
      'Demo video must be an MP4, WebM, MOV, M4V, or MKV file.',
      'INVALID_VIDEO_TYPE'
    );
  }
  const filename = file.name || `skill_demo_${Date.now()}.mp4`;
  const videoResult = await uploadVideoToServer({
    purpose: 'skill_demo',
    courseId: `skill_demo_${uid}`,
    file,
    filename,
    onProgress,
    onProgressDetail,
  });
  const nowIso = new Date().toISOString();
  return {
    id: Date.now(),
    name: videoResult.key,
    displayName: videoResult.filename,
    size: videoResult.size,
    contentType: videoResult.contentType,
    kind: 'video',
    createdAt: nowIso,
    updatedAt: nowIso,
    releaseTag: 'server',
    url: videoResult.accessUrl,
  };
}

export async function uploadMessageSwapVideo(
  conversationId: string,
  file: File,
  onProgress?: (pct: number) => void,
  onProgressDetail?: (info: UploadProgressInfo) => void
): Promise<CoursePrivateFileSummary> {
  if (!/\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name || '')) {
    throw new CourseFilesApiError(
      400,
      'Swap video must be an MP4, WebM, MOV, M4V, or MKV file.',
      'INVALID_VIDEO_TYPE'
    );
  }
  const filename = file.name || `swap_video_${Date.now()}.mp4`;
  const videoResult = await uploadVideoToServer({
    purpose: 'swap_video',
    conversationId,
    file,
    filename,
    onProgress,
    onProgressDetail,
  });
  const nowIso = new Date().toISOString();
  return {
    id: Date.now(),
    name: videoResult.key,
    displayName: videoResult.filename,
    size: videoResult.size,
    contentType: videoResult.contentType,
    kind: 'video',
    createdAt: nowIso,
    updatedAt: nowIso,
    releaseTag: 'server',
    url: videoResult.accessUrl,
  };
}

export async function replacePrivateCourseFile(
  courseId: string,
  _assetId: number | string,
  file: File,
  onProgress?: (pct: number) => void,
  onProgressDetail?: (info: UploadProgressInfo) => void
): Promise<CoursePrivateFileSummary> {
  const filename = file.name || `course_file_${Date.now()}.bin`;
  const result = await uploadVideoToServer({
    purpose: 'course_file',
    courseId,
    file,
    filename,
    onProgress,
    onProgressDetail,
  });
  const nowIso = new Date().toISOString();
  const releaseTag = result.provider === 'archive' ? 'archive' : 'server';
  return {
    id: Date.now(),
    name: result.key,
    displayName: result.filename,
    size: result.size,
    contentType: result.contentType,
    kind: inferClientKind(result.filename),
    createdAt: nowIso,
    updatedAt: nowIso,
    releaseTag,
    url: result.accessUrl,
    serverLabel: getStorageServerLabel(releaseTag, result.accessUrl),
  };
}

export function toCoursePrivateFileDocId(storageKeyOrName: string): string {
  const input = (storageKeyOrName || '').trim() || `file_${Date.now()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `cf_${part1}${part2}`;
}

export async function saveCoursePrivateFileRecord(
  courseId: string,
  file: CoursePrivateFileSummary
): Promise<void> {
  if (!db || !auth?.currentUser || !courseId) return;
  const storageKey = (file.name || file.displayName || '').trim().slice(0, 300);
  const displayName = (file.displayName || storageKey.split('/').pop() || 'course_file')
    .trim()
    .slice(0, 255);
  const url = (file.url || '').trim().slice(0, 1000);
  if (!storageKey || !displayName || !url) return;

  const docId = toCoursePrivateFileDocId(storageKey);
  const ref = doc(db, 'courses', courseId, 'privateFiles', docId);
  const existing = await getDoc(ref).catch(() => null);
  const safeSize = Math.max(0, Math.min(5368709120, Math.round(Number(file.size) || 0)));
  const contentType = (file.contentType || 'application/octet-stream').trim().slice(0, 120);
  const releaseTag = (file.releaseTag || 'server').trim().slice(0, 40);

  if (existing?.exists()) {
    const prev = existing.data();
    await setDoc(ref, {
      id: docId,
      courseId,
      creatorId: prev.creatorId || auth.currentUser.uid,
      storageKey,
      displayName,
      size: safeSize,
      contentType,
      kind: file.kind,
      releaseTag,
      url,
      createdAt: prev.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return;
  }

  await setDoc(ref, {
    id: docId,
    courseId,
    creatorId: auth.currentUser.uid,
    storageKey,
    displayName,
    size: safeSize,
    contentType,
    kind: file.kind,
    releaseTag,
    url,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteCoursePrivateFileRecord(
  courseId: string,
  storageKey: string
): Promise<void> {
  if (!db || !auth?.currentUser || !courseId || !storageKey) return;
  const docId = toCoursePrivateFileDocId(storageKey);
  try {
    await deleteDoc(doc(db, 'courses', courseId, 'privateFiles', docId));
  } catch {
    // Ignore if metadata record wasn't persisted separately (e.g. legacy B2 object)
  }
}

export function detectSourceServerNumber(
  activeUrl?: string,
  rawUrl?: string,
  releaseTagOrProvider?: string
): '1' | '2' | null {
  const tag = (releaseTagOrProvider || '').trim().toLowerCase();
  if (tag === 'archive' || tag === 'server 1' || tag.includes('archive') || tag === 'ia') {
    return '1';
  }
  const candidates = [activeUrl, rawUrl]
    .map((u) => (u || '').trim().toLowerCase())
    .filter(Boolean);
  for (const u of candidates) {
    if (
      u.includes('archive.org') ||
      u.includes('/f?t=') ||
      u.includes('.workers.dev/') ||
      /\/ia_[^/?&#]+/i.test(u) ||
      /key=[^&]*%2fia_/i.test(u)
    ) {
      return '1';
    }
  }
  if (tag === 'server' || tag === 'b2' || tag === 'staged' || tag === 'server 2') {
    return '2';
  }
  for (const u of candidates) {
    if (
      u.includes('backblazeb2.com') ||
      u.includes('cdn.luffi.tech') ||
      u.includes('/api/tigris/') ||
      u.includes('/api/course-files/')
    ) {
      return '2';
    }
  }
  return null;
}

export function getStorageServerLabel(
  releaseTagOrProvider?: string,
  url?: string
): 'Server 1' | 'Server 2' {
  return detectSourceServerNumber(url, undefined, releaseTagOrProvider) === '1'
    ? 'Server 1'
    : 'Server 2';
}

export function subscribeToCoursePrivateFiles(
  courseId: string,
  onFiles: (files: CoursePrivateFileSummary[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (!db || !courseId) return () => {};
  try {
    const colRef = collection(db, 'courses', courseId, 'privateFiles');
    return onSnapshot(
      colRef,
      (snapshot) => {
        const items: CoursePrivateFileSummary[] = snapshot.docs.map((d) => {
          const data = d.data();
          const displayName = (data.displayName || data.storageKey || 'course_file').trim();
          const releaseTag = (data.releaseTag || 'server').trim();
          const url = (data.url || '').trim();
          const kind = (data.kind || inferClientKind(displayName)) as CoursePrivateFileKind;
          const createdAt = data.createdAt?.toDate?.()
            ? data.createdAt.toDate().toISOString()
            : typeof data.createdAt === 'string'
            ? data.createdAt
            : new Date().toISOString();
          const updatedAt = data.updatedAt?.toDate?.()
            ? data.updatedAt.toDate().toISOString()
            : typeof data.updatedAt === 'string'
            ? data.updatedAt
            : createdAt;
          return {
            id: Number(d.id.replace(/\D/g, '').slice(0, 9)) || Date.now(),
            name: (data.storageKey || d.id).trim(),
            displayName,
            size: Number(data.size) || 0,
            contentType: (data.contentType || 'application/octet-stream').trim(),
            kind,
            createdAt,
            updatedAt,
            releaseTag,
            url,
            serverLabel: getStorageServerLabel(releaseTag, url),
          };
        });
        onFiles(items);
      },
      (err) => {
        onError?.(err);
      }
    );
  } catch (err) {
    onError?.(err instanceof Error ? err : new Error(String(err)));
    return () => {};
  }
}

export async function deletePrivateCourseFile(
  courseId: string,
  assetId: number | string,
  objectKey?: string
): Promise<void> {
  const token = await getFirebaseAuthToken();
  const params = new URLSearchParams({
    courseId,
    assetId: String(assetId),
  });
  if (objectKey) {
    params.set('key', objectKey);
  }
  const res = await fetch(getCourseFilesUrl(`/api/course-files/delete?${params.toString()}`), {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to delete course file.');
  }
}

export async function authorizeCourseFileDownload(
  courseId: string,
  assetId: number | string,
  mode: 'signed' | 'stream' = 'signed',
  disposition: 'attachment' | 'inline' = 'attachment',
  objectKey?: string
): Promise<CourseDownloadAuthResponse> {
  const token = await getFirebaseAuthToken();
  const params = new URLSearchParams({
    courseId,
    assetId: String(assetId),
    mode,
    disposition,
  });
  if (objectKey) {
    params.set('key', objectKey);
  }
  const endpoint = getCourseFilesUrl(`/api/course-files/download?${params.toString()}`);

  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    throw await parseErrorResponse(res, 'Not authorized to download this course file.');
  }

  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (mode === 'signed' && ct.includes('application/json')) {
    return (await res.json()) as CourseDownloadAuthResponse;
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const cd = res.headers.get('content-disposition') || '';
  const match = cd.match(/filename="?([^"]+)"?/i);
  return {
    ok: true,
    blobUrl,
    filename: match?.[1] || 'course_file',
    contentType: ct || 'application/octet-stream',
    size: blob.size,
  };
}

export interface PublicImageUploadResult {
  url: string;
  filename: string;
  assetId?: number;
  repo?: string;
  releaseTag?: string;
  publicKind?: PublicSkillswpaAssetKind;
}

export async function uploadPublicImageToSkillswpa(
  kind: PublicSkillswpaAssetKind,
  file: Blob,
  options?: {
    courseId?: string;
    certificateCode?: string;
    filename?: string;
    onProgress?: (pct: number) => void;
  }
): Promise<PublicImageUploadResult> {
  const inferredExt =
    file.type === 'image/jpeg'
      ? '.jpg'
      : file.type === 'image/webp'
      ? '.webp'
      : '.png';
  const rawName =
    options?.filename ||
    ('name' in file && typeof (file as File).name === 'string' && (file as File).name) ||
    `${kind}_${Date.now()}${inferredExt}`;

  const result = await uploadVideoToServer({
    purpose: kind,
    courseId: options?.courseId,
    certificateCode: options?.certificateCode,
    file,
    filename: rawName,
    onProgress: options?.onProgress,
  });
  return {
    url: result.accessUrl,
    filename: result.filename,
    releaseTag: result.provider === 'archive' ? 'archive' : 'server',
    publicKind: kind,
  };
}

export async function uploadThumbnailToSkillswpa(
  courseId: string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<{ url: string; filename: string; releaseTag?: string }> {
  const res = await uploadPublicImageToSkillswpa('thumbnail', file, {
    courseId,
    filename: file.name || `cover_${Date.now()}.png`,
    onProgress,
  });
  return {
    url: res.url,
    filename: res.filename,
    releaseTag: res.releaseTag,
  };
}

const archivedCertImageSignatures = new Set<string>();

export async function uploadCertificateImageToSkillswpa(
  cert: Certificate,
  options?: { force?: boolean }
): Promise<PublicImageUploadResult | null> {
  if (typeof document === 'undefined' || !auth?.currentUser || !cert.certificateCode) {
    return null;
  }

  const signature = [
    cert.certificateCode,
    cert.courseTitle,
    cert.courseCategory,
    cert.studentName,
    String(Boolean(cert.revoked)),
  ].join('|');

  if (!options?.force && archivedCertImageSignatures.has(signature)) {
    return null;
  }

  const pngBlob = await renderCertificatePngBlob(cert);
  const res = await uploadPublicImageToSkillswpa('certificate', pngBlob, {
    courseId: cert.courseId,
    certificateCode: cert.certificateCode,
    filename: `cert_${cert.certificateCode}.png`,
  });
  archivedCertImageSignatures.add(signature);
  return res;
}

export interface PrivateCourseDownloadRef {
  courseId: string;
  assetId: string;
  filename?: string;
}

export function parsePrivateCourseDownloadRef(rawUrl: string): PrivateCourseDownloadRef | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (!parsed.pathname.endsWith('/api/course-files/download')) {
      return null;
    }
    const courseId = (parsed.searchParams.get('courseId') || '').trim();
    const assetId = (parsed.searchParams.get('assetId') || '').trim();
    const filename = (parsed.searchParams.get('filename') || '').trim() || undefined;
    if (!courseId || !assetId) return null;
    return { courseId, assetId, filename };
  } catch {
    return null;
  }
}

export interface PrivateTigrisDownloadRef {
  key: string;
  filename?: string;
}

export function parseTigrisDownloadRef(rawUrl: string): PrivateTigrisDownloadRef | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (!parsed.pathname.endsWith('/api/tigris/presign-download')) {
      return null;
    }
    const key = (parsed.searchParams.get('key') || '').trim();
    const filename = (parsed.searchParams.get('filename') || '').trim() || undefined;
    if (!key) return null;
    return { key, filename };
  } catch {
    return null;
  }
}

export async function authorizeTigrisDownload(
  key: string,
  disposition: 'attachment' | 'inline' = 'inline',
  filename?: string
): Promise<CourseDownloadAuthResponse> {
  const token = await getFirebaseAuthToken();
  const params = new URLSearchParams({ key, disposition });
  if (filename) params.set('filename', filename);
  const res = await fetch(getVideoServerUrl(`/api/tigris/presign-download?${params.toString()}`), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Not authorized to access this private file.');
  }
  const data = (await res.json()) as {
    ok: true;
    downloadUrl: string;
    filename: string;
  };
  return {
    ok: true,
    downloadUrl: data.downloadUrl,
    filename: data.filename || filename || 'file',
    contentType: 'application/octet-stream',
    size: 0,
  };
}

export function useAuthorizedPrivateMediaUrl(
  rawUrl: string,
  options?: { preferStream?: boolean; enabled?: boolean }
): {
  resolvedUrl: string;
  loading: boolean;
  error: string | null;
  isPrivateRef: boolean;
  unauthenticated: boolean;
} {
  const preferStream = Boolean(options?.preferStream);
  const enabled = options?.enabled !== false;
  const ref = useMemo(() => parsePrivateCourseDownloadRef(rawUrl), [rawUrl]);
  const tigrisRef = useMemo(() => parseTigrisDownloadRef(rawUrl), [rawUrl]);
  const isPrivateRef = Boolean(ref || tigrisRef);

  const [authReadyUid, setAuthReadyUid] = useState<string | null>(() => auth?.currentUser?.uid || null);
  const [resolvedUrl, setResolvedUrl] = useState<string>(() => (isPrivateRef ? '' : rawUrl));
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [unauthenticated, setUnauthenticated] = useState<boolean>(false);

  useEffect(() => {
    if (!auth) {
      setAuthReadyUid(null);
      return;
    }
    setAuthReadyUid(auth.currentUser?.uid || null);
    return onAuthStateChanged(auth, (u) => {
      setAuthReadyUid(u?.uid || null);
    });
  }, []);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    if (!ref && !tigrisRef) {
      setResolvedUrl(rawUrl);
      setLoading(false);
      setError(null);
      setUnauthenticated(false);
      return;
    }

    if (!authReadyUid) {
      setResolvedUrl('');
      setLoading(false);
      setUnauthenticated(true);
      setError('Sign in with your SkillSwap account to stream this protected file.');
      return;
    }

    let cancelled = false;
    let createdBlobUrl = '';

    setLoading(true);
    setError(null);
    setUnauthenticated(false);

    const request = tigrisRef
      ? authorizeTigrisDownload(tigrisRef.key, 'inline', tigrisRef.filename)
      : authorizeCourseFileDownload(
          ref!.courseId,
          ref!.assetId,
          preferStream ? 'stream' : 'signed',
          'inline'
        );

    request
      .then((res) => {
        if (cancelled) {
          if (res.blobUrl) URL.revokeObjectURL(res.blobUrl);
          return;
        }
        const nextUrl = res.blobUrl || res.downloadUrl || '';
        if (res.blobUrl) createdBlobUrl = res.blobUrl;
        if (!nextUrl) {
          setError('Unable to authorize private media stream.');
          setResolvedUrl('');
        } else {
          setResolvedUrl(nextUrl);
          setError(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setResolvedUrl('');
        setError(err instanceof Error ? err.message : 'Unable to access private media.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [enabled, rawUrl, ref?.courseId, ref?.assetId, tigrisRef?.key, tigrisRef?.filename, preferStream, authReadyUid]);

  return { resolvedUrl, loading, error, isPrivateRef, unauthenticated };
}
