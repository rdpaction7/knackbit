import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '@/src/lib/firebase';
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
}

export interface CourseStorageStatusResponse {
  ok: boolean;
  tokenConfigured: boolean;
  privateRepoConfigured: boolean;
  ready: boolean;
  githubOwner: string;
  thumbnailsRepo: string;
  privateCourseRepo: string | null;
}

export interface CourseFilesListResponse {
  ok: boolean;
  configured: boolean;
  courseId: string;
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

function getCourseFilesUrl(endpointPath: string, isUploadEndpoint = false): string {
  const cfg = getPrivateCourseConfig();
  const skillCfg = getSkillSwapConfig();

  // Route streaming file uploads directly to the Cloudflare Worker when configured
  // so up to 100 MB (Free) / 500 MB (Paid) files transfer in 1 single request.
  if (isUploadEndpoint && isConfiguredValue(skillCfg.cloudflareWorkerUrl)) {
    const base = skillCfg.cloudflareWorkerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }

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

export function getUploadSizeLimitInfo(): { maxBytes: number; maxMb: number; isCustomServer: boolean } {
  const cfg = getPrivateCourseConfig();
  const skillCfg = getSkillSwapConfig();
  const isCustomServer =
    (isConfiguredValue(cfg.vercelApiBaseUrl) && /^https?:\/\//i.test(cfg.vercelApiBaseUrl.trim())) ||
    (isConfiguredValue(skillCfg.cloudflareWorkerUrl) && /^https?:\/\//i.test(skillCfg.cloudflareWorkerUrl.trim())) ||
    (isConfiguredValue(skillCfg.renderServerUrl) && /^https?:\/\//i.test(skillCfg.renderServerUrl.trim()));

  // Client allows direct uploads up to 100 MB (or 5 GB when Tigris presigned URLs are configured).
  return { maxBytes: 100 * 1024 * 1024, maxMb: 100, isCustomServer };
}

interface TigrisPresignUploadResponse {
  ok: true;
  bucket: string;
  key: string;
  filename: string;
  contentType: string;
  size: number;
  expiresIn: number;
  uploadUrl: string;
  accessUrl: string;
}

function sendXhrPutRaw(params: {
  url: string;
  file: Blob;
  contentType: string;
  onProgress?: (pct: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', params.url);
    xhr.setRequestHeader('Content-Type', toAsciiHeader(params.contentType) || 'application/octet-stream');
    params.onProgress?.(4);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(5, Math.min(96, Math.round((evt.loaded / evt.total) * 96)));
        params.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        resolve();
        return;
      }
      reject(
        new CourseFilesApiError(
          xhr.status || 500,
          `Direct Tigris upload failed (HTTP ${xhr.status}). Verify bucket CORS allows PUT from this origin.`,
          'TIGRIS_UPLOAD_FAILED'
        )
      );
    };

    xhr.onerror = () => {
      reject(
        new CourseFilesApiError(
          0,
          'Network or CORS error uploading directly to Tigris. Confirm your bucket CORS rule allows PUT from your app domain.',
          'TIGRIS_CORS_OR_NETWORK'
        )
      );
    };

    xhr.send(params.file);
  });
}

/**
 * Attempts a direct browser-to-Tigris presigned PUT upload (bypasses Vercel's 4.5 MB limit).
 * Returns `null` when Tigris credentials are not configured on the server so callers can fall back.
 */
async function tryPresignedTigrisUpload(params: {
  purpose: 'skill_demo' | 'course_file' | 'thumbnail' | 'avatar';
  courseId?: string;
  file: Blob;
  filename: string;
  onProgress?: (pct: number) => void;
}): Promise<TigrisPresignUploadResponse | null> {
  const token = await getFirebaseAuthToken();
  const res = await fetch(getCourseFilesUrl('/api/tigris/presign-upload'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      purpose: params.purpose,
      courseId: params.courseId || undefined,
      filename: params.filename,
      contentType: params.file.type || 'application/octet-stream',
      size: params.file.size,
    }),
  });

  if (res.status === 503 || res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Unable to initialize Tigris upload.');
  }
  const presign = (await res.json()) as TigrisPresignUploadResponse;
  if (!presign?.uploadUrl || !presign?.key) {
    return null;
  }

  await sendXhrPutRaw({
    url: presign.uploadUrl,
    file: params.file,
    contentType: presign.contentType || params.file.type || 'application/octet-stream',
    onProgress: params.onProgress,
  });

  return presign;
}

async function getFirebaseAuthToken(forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;
  if (!user) {
    throw new CourseFilesApiError(401, 'Please sign in with your SkillSwap account first.', 'UNAUTHENTICATED');
  }
  let token = await user.getIdToken(forceRefresh);
  if (!forceRefresh && user.emailVerified) {
    try {
      const tokenRes = await user.getIdTokenResult();
      if (!tokenRes.claims.email_verified) {
        token = await user.getIdToken(true);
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
      'This host rejected the upload size (HTTP 413). If deployed on Vercel Serverless without a worker, set VITE_CLOUDFLARE_WORKER_URL (cloudflare/worker.ts) to stream files up to 100 MB in 1 request.',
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
            'This host rejected the upload size (HTTP 413). If deployed on Vercel Serverless without a worker, set VITE_CLOUDFLARE_WORKER_URL (cloudflare/worker.ts) to stream files up to 100 MB in 1 request.',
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
  courseTitle = '',
  onProgress?: (pct: number) => void
): Promise<CoursePrivateFileSummary> {
  const filename = file.name || `course_file_${Date.now()}.bin`;
  const tigrisResult = await tryPresignedTigrisUpload({
    purpose: 'course_file',
    courseId,
    file,
    filename,
    onProgress,
  });
  if (tigrisResult) {
    const nowIso = new Date().toISOString();
    return {
      id: Date.now(),
      name: tigrisResult.key,
      displayName: tigrisResult.filename,
      size: tigrisResult.size,
      contentType: tigrisResult.contentType,
      kind: inferClientKind(tigrisResult.filename),
      createdAt: nowIso,
      updatedAt: nowIso,
      releaseTag: `tigris:${tigrisResult.bucket}`,
      url: tigrisResult.accessUrl,
    };
  }

  const { maxBytes } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new CourseFilesApiError(
      413,
      `File size (${sizeMb} MB) exceeds the 100 MB upload limit.`,
      'PAYLOAD_TOO_LARGE'
    );
  }
  const token = await getFirebaseAuthToken();
  const data = await sendXhrBinary({
    url: getCourseFilesUrl('/api/course-files/upload', true),
    method: 'POST',
    token,
    file,
    headers: {
      'x-course-id': toAsciiHeader(courseId),
      'x-file-name': encodeURIComponent(filename),
      'x-course-title': encodeURIComponent((courseTitle || '').slice(0, 80)),
    },
    onProgress,
  });
  return data.file as CoursePrivateFileSummary;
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
  onProgress?: (pct: number) => void
): Promise<CoursePrivateFileSummary> {
  if (!/\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name || '')) {
    throw new CourseFilesApiError(
      400,
      'Demo video must be an MP4, WebM, MOV, M4V, or MKV file.',
      'INVALID_VIDEO_TYPE'
    );
  }
  const filename = file.name || `skill_demo_${Date.now()}.mp4`;
  const tigrisResult = await tryPresignedTigrisUpload({
    purpose: 'skill_demo',
    courseId: `skill_demo_${uid}`,
    file,
    filename,
    onProgress,
  });
  if (tigrisResult) {
    const nowIso = new Date().toISOString();
    return {
      id: Date.now(),
      name: tigrisResult.key,
      displayName: tigrisResult.filename,
      size: tigrisResult.size,
      contentType: tigrisResult.contentType,
      kind: 'video',
      createdAt: nowIso,
      updatedAt: nowIso,
      releaseTag: `tigris:${tigrisResult.bucket}`,
      url: tigrisResult.accessUrl,
    };
  }

  const { maxBytes } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new CourseFilesApiError(
      413,
      `Video size (${sizeMb} MB) exceeds the 100 MB upload limit.`,
      'PAYLOAD_TOO_LARGE'
    );
  }
  const token = await getFirebaseAuthToken();
  const data = await sendXhrBinary({
    url: getCourseFilesUrl('/api/course-files/skill-demo', true),
    method: 'POST',
    token,
    file,
    headers: {
      'x-course-id': toAsciiHeader(`skill_demo_${uid}`),
      'x-skill-demo': '1',
      'x-file-name': encodeURIComponent(filename),
    },
    onProgress,
  });
  return data.file as CoursePrivateFileSummary;
}

export async function replacePrivateCourseFile(
  courseId: string,
  assetId: number | string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<CoursePrivateFileSummary> {
  const { maxBytes } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new CourseFilesApiError(
      413,
      `File size (${sizeMb} MB) exceeds the 100 MB upload limit.`,
      'PAYLOAD_TOO_LARGE'
    );
  }
  const token = await getFirebaseAuthToken();
  const data = await sendXhrBinary({
    url: getCourseFilesUrl('/api/course-files/replace'),
    method: 'POST',
    token,
    file,
    headers: {
      'x-course-id': toAsciiHeader(courseId),
      'x-asset-id': toAsciiHeader(String(assetId)),
      'x-file-name': encodeURIComponent(file.name || `course_file_${Date.now()}.bin`),
    },
    onProgress,
  });
  return data.file as CoursePrivateFileSummary;
}

export async function deletePrivateCourseFile(courseId: string, assetId: number | string): Promise<void> {
  const token = await getFirebaseAuthToken();
  const res = await fetch(
    getCourseFilesUrl(`/api/course-files/delete?courseId=${encodeURIComponent(courseId)}&assetId=${encodeURIComponent(String(assetId))}`),
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Failed to delete course file.');
  }
}

export async function authorizeCourseFileDownload(
  courseId: string,
  assetId: number | string,
  mode: 'signed' | 'stream' = 'signed',
  disposition: 'attachment' | 'inline' = 'attachment'
): Promise<CourseDownloadAuthResponse> {
  const token = await getFirebaseAuthToken();
  const endpoint = getCourseFilesUrl(
    `/api/course-files/download?courseId=${encodeURIComponent(courseId)}&assetId=${encodeURIComponent(
      String(assetId)
    )}&mode=${mode}&disposition=${disposition}`
  );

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

  if (kind === 'thumbnail' || kind === 'avatar') {
    const tigrisResult = await tryPresignedTigrisUpload({
      purpose: kind,
      courseId: options?.courseId,
      file,
      filename: rawName,
      onProgress: options?.onProgress,
    });
    if (tigrisResult) {
      return {
        url: tigrisResult.accessUrl,
        filename: tigrisResult.filename,
        repo: `tigris:${tigrisResult.bucket}`,
        releaseTag: `tigris:${tigrisResult.bucket}`,
        publicKind: kind,
      };
    }
  }

  const { maxBytes } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new CourseFilesApiError(
      413,
      `Image size (${sizeMb} MB) exceeds the 100 MB upload limit.`,
      'PAYLOAD_TOO_LARGE'
    );
  }
  const token = await getFirebaseAuthToken();

  const headers: Record<string, string> = {
    'x-public-kind': kind,
    'x-file-name': encodeURIComponent(rawName),
  };
  if (options?.courseId) {
    headers['x-course-id'] = toAsciiHeader(options.courseId);
  }
  if (options?.certificateCode) {
    headers['x-certificate-code'] = toAsciiHeader(options.certificateCode);
  }

  const data = await sendXhrBinary({
    url: getCourseFilesUrl('/api/course-files/thumbnail', true),
    method: 'POST',
    token,
    file,
    headers,
    onProgress: options?.onProgress,
  });
  return {
    url: String(data.url || ''),
    filename: String(data.filename || rawName),
    assetId: typeof data.assetId === 'number' ? data.assetId : undefined,
    repo: typeof data.repo === 'string' ? data.repo : undefined,
    releaseTag: typeof data.releaseTag === 'string' ? data.releaseTag : undefined,
    publicKind:
      data.publicKind === 'thumbnail' || data.publicKind === 'avatar' || data.publicKind === 'certificate'
        ? data.publicKind
        : kind,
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
  const res = await fetch(getCourseFilesUrl(`/api/tigris/presign-download?${params.toString()}`), {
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
