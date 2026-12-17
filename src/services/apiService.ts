import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { OWNER_EMAIL } from '@/src/lib/constants';
import { getSkillSwapConfig, isConfiguredValue } from '@/src/lib/appConfig';
import { adminExecuteCommandViaFirestore } from '@/src/services/firestoreService';

function toAsciiHeader(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, '').trim();
}

function getApiUrl(endpointPath: string): string {
  const cfg = getSkillSwapConfig();
  if (isConfiguredValue(cfg.renderServerUrl)) {
    const base = cfg.renderServerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  return endpointPath;
}

export function resolveInlineMediaUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/storage/') || trimmed.startsWith('/src/') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  const cfg = getSkillSwapConfig();
  const hasRenderServer = isConfiguredValue(cfg.renderServerUrl) && /^https?:\/\//i.test(cfg.renderServerUrl.trim());
  const isLocalDev = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  if (
    (hasRenderServer || isLocalDev) &&
    /^https:\/\/(github\.com|objects\.githubusercontent\.com|raw\.githubusercontent\.com)\//i.test(trimmed)
  ) {
    return getApiUrl(`/api/storage/inline?url=${encodeURIComponent(trimmed)}`);
  }
  return trimmed;
}

async function getBearerHeaders(
  extra: Record<string, string> = {},
  forceRefresh = false
): Promise<Record<string, string>> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('You must be signed in with a real account to perform this action.');
  }
  let token = await user.getIdToken(forceRefresh);
  if (!forceRefresh && user.emailVerified) {
    try {
      const tokenRes = await user.getIdTokenResult();
      if (!tokenRes.claims.email_verified) {
        token = await user.getIdToken(true);
      }
    } catch {
      // Proceed with existing token if claim check fails
    }
  }
  const cfg = getSkillSwapConfig();
  const cfgHeaders: Record<string, string> = {};
  if (isConfiguredValue(cfg.githubPatToken)) cfgHeaders['x-github-pat'] = toAsciiHeader(cfg.githubPatToken);
  if (isConfiguredValue(cfg.githubUsername)) cfgHeaders['x-github-username'] = toAsciiHeader(cfg.githubUsername);
  if (isConfiguredValue(cfg.githubRepoId)) cfgHeaders['x-github-repo'] = toAsciiHeader(cfg.githubRepoId);
  if (isConfiguredValue(cfg.firebaseToken)) cfgHeaders['x-firebase-upload-token'] = toAsciiHeader(cfg.firebaseToken);

  return {
    Authorization: `Bearer ${token}`,
    ...cfgHeaders,
    ...extra,
  };
}

function isJsonResponse(res: Response): boolean {
  return (res.headers.get('content-type') || '').toLowerCase().includes('application/json');
}

async function readJsonSafely<T = Record<string, unknown>>(res: Response): Promise<T | null> {
  if (!isJsonResponse(res)) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function getAdminStatus(): Promise<{
  isAdmin: boolean;
  isOwner: boolean;
  rank: 'owner' | 'admin' | 'member';
  uid: string;
  email: string;
  emailVerified: boolean;
  adminMode: string;
}> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('You must be signed in with a real account to perform this action.');
  }
  const email = (user.email || '').toLowerCase();
  const isOwnerEmail = email === OWNER_EMAIL;

  try {
    const headers = await getBearerHeaders();
    const res = await fetch(getApiUrl('/api/admin/status'), { headers });
    const data = await readJsonSafely<{
      isAdmin: boolean;
      isOwner?: boolean;
      rank?: 'owner' | 'admin' | 'member';
      uid: string;
      email: string;
      emailVerified: boolean;
      adminMode: string;
      error?: string;
    }>(res);
    if (data) {
      if (!res.ok) throw new Error(data.error || 'Failed to check admin status');
      const isOwner = Boolean(data.isOwner ?? isOwnerEmail);
      const isAdmin = Boolean(data.isAdmin || isOwner);
      return {
        isAdmin,
        isOwner,
        rank: data.rank ?? (isOwner ? 'owner' : isAdmin ? 'admin' : 'member'),
        uid: data.uid,
        email: data.email,
        emailVerified: data.emailVerified,
        adminMode: data.adminMode,
      };
    }
  } catch (err) {
    // Only fall back when backend /api route is missing (static hosting like Vercel)
    if (err instanceof Error && !err.message.includes('Unexpected token') && !err.message.includes('Failed to fetch')) {
      throw err;
    }
  }

  let isPromotedAdmin = false;
  if (!isOwnerEmail && db) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      isPromotedAdmin = adminSnap.exists();
    } catch {
      isPromotedAdmin = false;
    }
  }
  const isAdmin = isOwnerEmail || isPromotedAdmin;

  return {
    isAdmin,
    isOwner: isOwnerEmail,
    rank: isOwnerEmail ? 'owner' : isPromotedAdmin ? 'admin' : 'member',
    uid: user.uid,
    email,
    emailVerified: user.emailVerified,
    adminMode: 'firebase-auth-rules',
  };
}

export interface AdminCommandResult {
  ok: boolean;
  action: string;
  message: string;
  count?: number;
  users?: Array<{
    uid: string;
    email: string;
    displayName: string;
    username: string;
    role: string;
    status: string;
    balance: number;
  }>;
  table?: {
    headers: string[];
    rows: string[][];
  };
  lines?: string[];
  refreshScopes?: Array<'users' | 'courses' | 'skills' | 'reports' | 'categories' | 'audit' | 'wallet'>;
  targetUid?: string;
  targetLabel?: string;
  amount?: number;
  beforeBalance?: number;
  afterBalance?: number;
  auditId?: string;
}

export async function executeAdminCommand(command: string): Promise<AdminCommandResult> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('You must be signed in with a real account to perform this action.');
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const headers = await getBearerHeaders({ 'Content-Type': 'application/json' }, attempt === 1);
      const res = await fetch(getApiUrl('/api/admin/command'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ command }),
      });

      const data = await readJsonSafely<AdminCommandResult & { error?: string }>(res);
      if (data) {
        if (!res.ok) {
          const msg = data.error || 'Command failed';
          const isPermError =
            res.status === 403 ||
            msg.includes('PERMISSION_DENIED') ||
            msg.includes('Missing or insufficient permissions');
          if (attempt === 0 && isPermError) {
            await user.reload().catch(() => {});
            continue;
          }
          throw new Error(msg);
        }
        return data;
      }
      break;
    } catch (err) {
      if (err instanceof Error && !err.message.includes('Unexpected token') && !err.message.includes('Failed to fetch')) {
        const isPermError =
          err.message.includes('PERMISSION_DENIED') ||
          err.message.includes('Missing or insufficient permissions');
        if (attempt === 0 && isPermError) {
          await user.reload().catch(() => {});
          continue;
        }
        throw err;
      }
      break;
    }
  }

  // Static deployment fallback (e.g. Vercel): execute directly against hardened Firestore rules
  return adminExecuteCommandViaFirestore(command, {
    uid: user.uid,
    email: user.email || '',
  });
}

export async function getStorageStatus(): Promise<{
  ready: boolean;
  tokenConfigured: boolean;
  maxFileSizeMb: number;
}> {
  const cfg = getSkillSwapConfig();
  const hasRenderUploader =
    isConfiguredValue(cfg.renderUploaderUrl) &&
    /^https?:\/\//i.test(cfg.renderUploaderUrl.trim()) &&
    isConfiguredValue(cfg.firebaseToken);
  const hasFrontendStorageConfig =
    isConfiguredValue(cfg.githubPatToken) &&
    isConfiguredValue(cfg.githubUsername) &&
    isConfiguredValue(cfg.githubRepoId);

  if (hasRenderUploader) {
    return {
      ready: true,
      tokenConfigured: true,
      maxFileSizeMb: 100,
    };
  }

  try {
    const headers = await getBearerHeaders();
    const res = await fetch(getApiUrl('/api/storage/status'), { headers });
    const data = await readJsonSafely<{
      ready: boolean;
      tokenConfigured: boolean;
      maxFileSizeMb: number;
      error?: string;
    }>(res);
    if (data) {
      if (!res.ok) throw new Error(data.error || 'Failed to check storage status');
      return data;
    }
  } catch {
    // Fall back to configured client storage check on static hosting
  }

  return {
    ready: hasFrontendStorageConfig,
    tokenConfigured: hasFrontendStorageConfig,
    maxFileSizeMb: 100,
  };
}

export const getRenderUploadStatus = getStorageStatus;

function fileToBase64(file: File, onProgress: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.max(10, Math.min(45, Math.round((evt.loaded / evt.total) * 45))));
      }
    };
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Unable to read selected file from gallery.'));
    reader.readAsDataURL(file);
  });
}

async function uploadMediaDirectStorageFallback(
  file: File,
  onProgress: (pct: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  const cfg = getSkillSwapConfig();
  if (
    !isConfiguredValue(cfg.githubPatToken) ||
    !isConfiguredValue(cfg.githubUsername) ||
    !isConfiguredValue(cfg.githubRepoId)
  ) {
    throw new Error('SkillSwap Cloud Storage is not configured yet.');
  }

  const owner = cfg.githubUsername.trim();
  const repo = cfg.githubRepoId.trim();
  const pat = toAsciiHeader(cfg.githubPatToken);
  const safeFilename = file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `media_${Date.now()}.bin`;
  const headers = {
    Authorization: `Bearer ${pat}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  onProgress(15);

  const releasesRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=100`,
    { headers }
  );

  if (releasesRes.status === 401) {
    throw new Error('SkillSwap Cloud Storage token was rejected or expired (HTTP 401).');
  }

  if (releasesRes.status === 403) {
    throw new Error('SkillSwap Cloud Storage credentials lack upload permission (HTTP 403).');
  }

  if (releasesRes.status === 404) {
    throw new Error('SkillSwap Cloud Storage bucket could not be reached. Please verify storage credentials.');
  }

  if (releasesRes.ok) {
    const releases = (await readJsonSafely<Array<{
      tag_name: string;
      draft: boolean;
      created_at: string;
      upload_url: string;
      assets?: Array<{ id: number }>;
    }>>(releasesRes)) || [];

    const nonDraft = releases
      .filter((r) => !r.draft)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    let targetRelease = nonDraft[0];
    const assetCount = targetRelease && Array.isArray(targetRelease.assets) ? targetRelease.assets.length : 0;

    if (!targetRelease || assetCount >= 999) {
      const existingTags = new Set(releases.map((r) => r.tag_name.toLowerCase()));
      let idx = releases.length + 1;
      while (existingTags.has(`media-v${idx}`)) idx += 1;
      const createPayload = {
        tag_name: `media-v${idx}`,
        name: `SkillSwap Media media-v${idx}`,
        body: 'Automated SkillSwap media storage bucket.',
        draft: false,
        prerelease: false,
      };
      const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases`;
      let createRes = await fetch(releasesUrl, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(createPayload),
      });

      if (createRes.status === 422) {
        const initRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/README.md`,
          {
            method: 'PUT',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: 'Initialize SkillSwap storage bucket',
              content: btoa('# SkillSwap Storage\n'),
            }),
          }
        );
        if (initRes.ok) {
          createRes = await fetch(releasesUrl, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify(createPayload),
          });
        }
      }

      if (createRes.status === 401) {
        throw new Error('SkillSwap Cloud Storage token was rejected or expired (HTTP 401).');
      }
      if (createRes.status === 403) {
        throw new Error('SkillSwap Cloud Storage credentials lack write permission (HTTP 403).');
      }
      if (createRes.ok) {
        const created = await readJsonSafely<typeof targetRelease>(createRes);
        if (created) targetRelease = created;
      }
    }

    if (targetRelease?.upload_url) {
      try {
        const uploadBaseUrl = targetRelease.upload_url.replace(/\{[^}]*\}/g, '');
        const uniqueName = `${Date.now()}_${safeFilename}`;
        const uploadedUrl = await new Promise<string>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', `${uploadBaseUrl}?name=${encodeURIComponent(uniqueName)}`);
          xhr.setRequestHeader('Authorization', `Bearer ${pat}`);
          xhr.setRequestHeader('Accept', 'application/vnd.github+json');
          xhr.setRequestHeader('Content-Type', toAsciiHeader(file.type || '') || 'application/octet-stream');
          xhr.upload.onprogress = (evt) => {
            if (evt.lengthComputable && evt.total > 0) {
              onProgress(Math.max(20, Math.min(95, Math.round(20 + (evt.loaded / evt.total) * 75))));
            }
          };
          xhr.onload = () => {
            try {
              const json = JSON.parse(xhr.responseText || '{}');
              if (xhr.status >= 200 && xhr.status < 300 && json.browser_download_url) {
                resolve(String(json.browser_download_url));
              } else {
                reject(new Error(json.message || 'Direct asset upload did not complete.'));
              }
            } catch {
              reject(new Error('Direct asset upload returned an unexpected response.'));
            }
          };
          xhr.onerror = () => reject(new Error('Direct asset upload blocked by browser CORS.'));
          xhr.send(file);
        });
        onProgress(100);
        return { url: uploadedUrl, filename: safeFilename, size: file.size };
      } catch {
        // Fall through to Contents API fallback if uploads.github.com rejects CORS
      }
    }
  }

  if (file.size > 24 * 1024 * 1024) {
    throw new Error('File exceeds the 24 MB browser upload limit on static hosting. Try a smaller file.');
  }

  const contentBase64 = await fileToBase64(file, onProgress);
  onProgress(65);
  const uploadPath = `uploads/${Date.now()}_${safeFilename}`;
  const putRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${uploadPath}`,
    {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Upload media ${safeFilename}`,
        content: contentBase64,
      }),
    }
  );
  if (putRes.status === 401) {
    throw new Error('SkillSwap Cloud Storage token was rejected or expired (HTTP 401).');
  }
  if (putRes.status === 403) {
    throw new Error('SkillSwap Cloud Storage credentials lack write/upload permission (HTTP 403).');
  }
  if (putRes.status === 404) {
    throw new Error('SkillSwap Cloud Storage bucket could not be reached. Please verify storage credentials.');
  }
  const putJson = await readJsonSafely<{ content?: { download_url?: string }; message?: string }>(putRes);
  if (!putRes.ok || !putJson?.content?.download_url) {
    throw new Error(putJson?.message || 'Unable to upload file to SkillSwap Storage right now.');
  }

  onProgress(100);
  return { url: putJson.content.download_url, filename: safeFilename, size: file.size };
}

async function uploadToRenderUploaderService(
  file: File,
  onProgress: (pct: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  const cfg = getSkillSwapConfig();
  const base = (cfg.renderUploaderUrl || '').trim().replace(/\/+$/, '');
  if (!base || !/^https?:\/\//i.test(base) || !isConfiguredValue(cfg.firebaseToken)) {
    throw new Error('Render uploader service is not configured.');
  }

  const safeFilename = file.name.replace(/[^a-zA-Z0-9._-]/g, '_') || `media_${Date.now()}.bin`;
  onProgress(3);

  // Wake Render free-tier dyno if sleeping before streaming the binary payload
  try {
    await fetch(`${base}/health`, { method: 'GET' });
  } catch {
    // Proceed directly to upload attempt
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let processingTimer: ReturnType<typeof setInterval> | null = null;
    let currentPct = 5;
    onProgress(currentPct);

    const stopTimer = () => {
      if (processingTimer) {
        clearInterval(processingTimer);
        processingTimer = null;
      }
    };

    const uploadUrl = `${base}/upload?filename=${encodeURIComponent(safeFilename)}&name=${encodeURIComponent(safeFilename)}`;
    xhr.open('POST', uploadUrl);
    // Only send headers allowed by the Render uploader CORS policy (Authorization, Content-Type)
    xhr.setRequestHeader('Authorization', `Bearer ${toAsciiHeader(cfg.firebaseToken)}`);
    xhr.setRequestHeader('Content-Type', toAsciiHeader(file.type || '') || 'application/octet-stream');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(5, Math.min(88, Math.round((evt.loaded / evt.total) * 88)));
        currentPct = pct;
        onProgress(pct);
        if (evt.loaded >= evt.total && !processingTimer) {
          processingTimer = setInterval(() => {
            currentPct = Math.min(97, currentPct + 2);
            onProgress(currentPct);
          }, 350);
        }
      }
    };

    xhr.onload = () => {
      stopTimer();
      try {
        const json = JSON.parse(xhr.responseText || '{}') as {
          url?: string;
          downloadUrl?: string;
          browser_download_url?: string;
          assetUrl?: string;
          filename?: string;
          name?: string;
          size?: number;
          error?: string;
          data?: { url?: string; downloadUrl?: string; filename?: string; size?: number };
        };
        const resolvedUrl =
          json.url ||
          json.downloadUrl ||
          json.browser_download_url ||
          json.assetUrl ||
          json.data?.url ||
          json.data?.downloadUrl;
        if (xhr.status >= 200 && xhr.status < 300 && resolvedUrl) {
          onProgress(100);
          resolve({
            url: resolvedUrl,
            filename: json.filename || json.name || json.data?.filename || safeFilename,
            size: Number(json.size || json.data?.size || file.size),
          });
        } else {
          reject(new Error(json.error || `Render upload failed (${xhr.status}).`));
        }
      } catch {
        reject(new Error(`Render upload returned an unexpected response (${xhr.status}).`));
      }
    };

    xhr.onerror = () => {
      stopTimer();
      reject(new Error('Network error while uploading file to Render uploader.'));
    };

    xhr.send(file);
  });
}

function uploadViaBackendApi(
  file: File,
  token: string,
  onProgress: (pct: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  return new Promise((resolve, reject) => {
    const cfg = getSkillSwapConfig();
    const xhr = new XMLHttpRequest();
    let processingTimer: ReturnType<typeof setInterval> | null = null;
    let currentPct = 2;
    onProgress(currentPct);

    const stopTimer = () => {
      if (processingTimer) {
        clearInterval(processingTimer);
        processingTimer = null;
      }
    };

    xhr.open('POST', getApiUrl('/api/storage/upload'));
    xhr.setRequestHeader('Authorization', `Bearer ${toAsciiHeader(token)}`);
    xhr.setRequestHeader('Content-Type', toAsciiHeader(file.type || '') || 'application/octet-stream');
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name || `media_${Date.now()}.bin`));
    if (isConfiguredValue(cfg.githubPatToken)) {
      xhr.setRequestHeader('x-github-pat', toAsciiHeader(cfg.githubPatToken));
    }
    if (isConfiguredValue(cfg.githubUsername)) {
      xhr.setRequestHeader('x-github-username', toAsciiHeader(cfg.githubUsername));
    }
    if (isConfiguredValue(cfg.githubRepoId)) {
      xhr.setRequestHeader('x-github-repo', toAsciiHeader(cfg.githubRepoId));
    }
    if (isConfiguredValue(cfg.firebaseToken)) {
      xhr.setRequestHeader('x-firebase-upload-token', toAsciiHeader(cfg.firebaseToken));
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(5, Math.min(88, Math.round((evt.loaded / evt.total) * 88)));
        currentPct = pct;
        onProgress(pct);
        if (evt.loaded >= evt.total && !processingTimer) {
          processingTimer = setInterval(() => {
            currentPct = Math.min(97, currentPct + 2);
            onProgress(currentPct);
          }, 350);
        }
      }
    };

    xhr.onload = () => {
      stopTimer();
      const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
      if (
        xhr.status === 404 ||
        xhr.status === 405 ||
        xhr.status === 501 ||
        !contentType.includes('application/json')
      ) {
        uploadMediaDirectStorageFallback(file, onProgress).then(resolve).catch(reject);
        return;
      }
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && json.url) {
          onProgress(100);
          resolve({ url: json.url, filename: json.filename || file.name, size: json.size || file.size });
        } else {
          reject(new Error(json.error || `Upload failed (${xhr.status}).`));
        }
      } catch {
        uploadMediaDirectStorageFallback(file, onProgress).then(resolve).catch(reject);
      }
    };

    xhr.onerror = () => {
      stopTimer();
      uploadMediaDirectStorageFallback(file, onProgress).then(resolve).catch((err) => {
        reject(err instanceof Error ? err : new Error('Network error while uploading file to SkillSwap Storage.'));
      });
    };
    xhr.send(file);
  });
}

export async function uploadMediaWithProgress(
  file: File,
  onProgress: (pct: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  const user = auth?.currentUser;
  if (!user) {
    throw new Error('Sign in required to upload media.');
  }

  const cfg = getSkillSwapConfig();
  const hasRenderUploader =
    isConfiguredValue(cfg.renderUploaderUrl) &&
    /^https?:\/\//i.test(cfg.renderUploaderUrl.trim()) &&
    isConfiguredValue(cfg.firebaseToken);

  if (hasRenderUploader) {
    try {
      return await uploadToRenderUploaderService(file, onProgress);
    } catch (renderErr) {
      // Fall back to local Express /api/storage/upload (<= 32 MB on Cloud Run) or direct fallback (<= 24 MB)
      try {
        const token = await user.getIdToken();
        return await uploadViaBackendApi(file, token, onProgress);
      } catch {
        throw renderErr;
      }
    }
  }

  const token = await user.getIdToken();
  return uploadViaBackendApi(file, token, onProgress);
}

export const uploadToRenderWithProgress = uploadMediaWithProgress;

export async function getGithubStatus() {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/github/status', { headers });
  const data = await readJsonSafely(res);
  if (!data) throw new Error('Storage status endpoint unavailable on static hosting.');
  return data;
}

export async function getGithubOAuthUrl(): Promise<{ url: string }> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/github/oauth/url', { headers });
  const data = await readJsonSafely<{ url?: string; error?: string }>(res);
  if (!res.ok || !data?.url) throw new Error(data?.error || 'OAuth unavailable');
  return { url: data.url };
}

export async function disconnectGithub() {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/github/disconnect', { method: 'POST', headers });
  return (await readJsonSafely(res)) || { ok: res.ok };
}

export async function listGithubRepos() {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/github/repos', { headers });
  const data = await readJsonSafely<{
    error?: string;
    repos?: Array<{
      fullName: string;
      name: string;
      owner: string;
      defaultBranch: string;
      isPrivate: boolean;
    }>;
  }>(res);
  if (!res.ok || !data?.repos) throw new Error(data?.error || 'Failed to load repositories');
  return data.repos;
}

export async function listGithubBranches(owner: string, repo: string): Promise<string[]> {
  const headers = await getBearerHeaders();
  const res = await fetch(`/api/github/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`, { headers });
  const data = await readJsonSafely<{ branches?: string[]; error?: string }>(res);
  if (!res.ok || !data?.branches) throw new Error(data?.error || 'Failed to load branches');
  return data.branches;
}

export async function listGithubContents(owner: string, repo: string, branch: string, folderPath: string) {
  const headers = await getBearerHeaders();
  const res = await fetch(
    `/api/github/contents?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}&branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(folderPath)}`,
    { headers }
  );
  const data = await readJsonSafely<{
    items?: Array<{ name: string; path: string; type: string; sha: string; size: number }>;
    error?: string;
  }>(res);
  if (!res.ok || !data?.items) throw new Error(data?.error || 'Failed to list contents');
  return data.items;
}

export async function commitToGithub(payload: {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  contentBase64: string;
  commitMessage: string;
  allowOverwrite: boolean;
}) {
  const headers = await getBearerHeaders({ 'Content-Type': 'application/json' });
  const res = await fetch('/api/github/commit', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await readJsonSafely<{
    ok: true;
    commitSha: string;
    commitUrl: string;
    fileUrl: string;
    path: string;
    error?: string;
    conflict?: boolean;
  }>(res);
  if (!res.ok || !data) {
    const err = new Error(data?.error || 'Storage commit failed') as Error & { conflict?: boolean };
    err.conflict = Boolean(data?.conflict);
    throw err;
  }
  return data as { ok: true; commitSha: string; commitUrl: string; fileUrl: string; path: string };
}

export async function verifyRewardedAdCompletion(): Promise<{ configured: boolean; verified: boolean; error?: string }> {
  try {
    const headers = await getBearerHeaders({ 'Content-Type': 'application/json' });
    const res = await fetch(getApiUrl('/api/rewards/ad-verify'), { method: 'POST', headers });
    const data = await readJsonSafely<{ configured: boolean; verified: boolean; error?: string }>(res);
    if (data) {
      return data;
    }
    return {
      configured: false,
      verified: false,
      error:
        'Rewarded-ad server-side verification (SSV) is unavailable on static hosting. Connect a backend SSV callback endpoint to enable ad rewards.',
    };
  } catch (err) {
    return {
      configured: false,
      verified: false,
      error:
        err instanceof Error && !err.message.includes('Unexpected token')
          ? err.message
          : 'Rewarded-ad verification service is currently offline.',
    };
  }
}

export {
  syncCertificateToGithubRelease,
  type CertificateReleaseSyncResult,
} from '@/src/services/certificateReleaseService';
