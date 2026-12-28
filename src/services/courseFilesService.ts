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

  if (isCustomServer) {
    return { maxBytes: 100 * 1024 * 1024, maxMb: 100, isCustomServer: true };
  }
  return { maxBytes: 4.4 * 1024 * 1024, maxMb: 4.5, isCustomServer: false };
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
      'File exceeds the 4.5 MB Vercel serverless upload limit. Please compress the file or upload in smaller ZIP parts.',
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
            'File exceeds the 4.5 MB Vercel serverless upload limit. Please compress or split files under 4.5 MB.',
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
  const { maxBytes, isCustomServer } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const limitMsg = isCustomServer
      ? `File size (${sizeMb} MB) exceeds the 100 MB backend limit.`
      : `File size (${sizeMb} MB) exceeds Vercel's 4.5 MB serverless limit. To upload up to 100 MB files, configure renderServerUrl in App.tsx or compress/split the file under 4.5 MB.`;
    throw new CourseFilesApiError(413, limitMsg, 'PAYLOAD_TOO_LARGE');
  }
  const token = await getFirebaseAuthToken();
  const data = await sendXhrBinary({
    url: getCourseFilesUrl('/api/course-files/upload', true),
    method: 'POST',
    token,
    file,
    headers: {
      'x-course-id': toAsciiHeader(courseId),
      'x-file-name': encodeURIComponent(file.name || `course_file_${Date.now()}.bin`),
      'x-course-title': encodeURIComponent((courseTitle || '').slice(0, 80)),
    },
    onProgress,
  });
  return data.file as CoursePrivateFileSummary;
}

export async function uploadSkillDemoVideo(
  uid: string,
  file: File,
  onProgress?: (pct: number) => void
): Promise<CoursePrivateFileSummary> {
  const { maxBytes, isCustomServer } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const limitMsg = isCustomServer
      ? `Video size (${sizeMb} MB) exceeds the 100 MB upload limit.`
      : `Video size (${sizeMb} MB) exceeds Vercel's 4.5 MB limit. Configure cloudflareWorkerUrl to upload up to 100 MB demo videos in 1 request, or trim/compress under 4.5 MB.`;
    throw new CourseFilesApiError(413, limitMsg, 'PAYLOAD_TOO_LARGE');
  }
  if (!/\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name || '')) {
    throw new CourseFilesApiError(
      400,
      'Demo video must be an MP4, WebM, MOV, M4V, or MKV file.',
      'INVALID_VIDEO_TYPE'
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
      'x-file-name': encodeURIComponent(file.name || `skill_demo_${Date.now()}.mp4`),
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
  const { maxBytes, isCustomServer } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const limitMsg = isCustomServer
      ? `File size (${sizeMb} MB) exceeds the 100 MB backend limit.`
      : `File size (${sizeMb} MB) exceeds Vercel's 4.5 MB serverless limit. To upload up to 100 MB files, configure renderServerUrl in App.tsx or compress/split the file under 4.5 MB.`;
    throw new CourseFilesApiError(413, limitMsg, 'PAYLOAD_TOO_LARGE');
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
  const { maxBytes, isCustomServer } = getUploadSizeLimitInfo();
  if (file.size > maxBytes) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    const limitMsg = isCustomServer
      ? `Image size (${sizeMb} MB) exceeds the 100 MB backend limit.`
      : `Image size (${sizeMb} MB) exceeds Vercel's 4.5 MB serverless limit. Please compress the image under 4.5 MB.`;
    throw new CourseFilesApiError(413, limitMsg, 'PAYLOAD_TOO_LARGE');
  }
  const token = await getFirebaseAuthToken();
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
  const isPrivateRef = Boolean(ref);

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
    if (!ref) {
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
      setError('Sign in with your SkillSwap account to stream this protected course file.');
      return;
    }

    let cancelled = false;
    let createdBlobUrl = '';

    setLoading(true);
    setError(null);
    setUnauthenticated(false);

    authorizeCourseFileDownload(
      ref.courseId,
      ref.assetId,
      preferStream ? 'stream' : 'signed',
      'inline'
    )
      .then((res) => {
        if (cancelled) {
          if (res.blobUrl) URL.revokeObjectURL(res.blobUrl);
          return;
        }
        const nextUrl = res.blobUrl || res.downloadUrl || '';
        if (res.blobUrl) createdBlobUrl = res.blobUrl;
        if (!nextUrl) {
          setError('Unable to authorize course media stream.');
          setResolvedUrl('');
        } else {
          setResolvedUrl(nextUrl);
          setError(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setResolvedUrl('');
        setError(err instanceof Error ? err.message : 'Unable to access private course media.');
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
  }, [enabled, rawUrl, ref?.courseId, ref?.assetId, preferStream, authReadyUid]);

  return { resolvedUrl, loading, error, isPrivateRef, unauthenticated };
}
