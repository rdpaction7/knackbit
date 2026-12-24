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
  if (isConfiguredValue(cfg.githubUsername)) cfgHeaders['x-github-username'] = toAsciiHeader(cfg.githubUsername);
  if (isConfiguredValue(cfg.githubRepoId)) cfgHeaders['x-github-repo'] = toAsciiHeader(cfg.githubRepoId);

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
    // Backend unavailable
  }

  return {
    ready: false,
    tokenConfigured: false,
    maxFileSizeMb: 100,
  };
}

export const getRenderUploadStatus = getStorageStatus;

function uploadViaBackendApi(
  file: File,
  token: string,
  onProgress: (pct: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  return new Promise((resolve, reject) => {
    const cfg = getSkillSwapConfig();
    const isCustomServer = isConfiguredValue(cfg.renderServerUrl) && /^https?:\/\//i.test(cfg.renderServerUrl.trim());
    const maxBytes = isCustomServer ? 100 * 1024 * 1024 : 4.4 * 1024 * 1024;
    if (file.size > maxBytes) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      const msg = isCustomServer
        ? `File size (${sizeMb} MB) exceeds the 100 MB backend limit.`
        : `File size (${sizeMb} MB) exceeds Vercel's 4.5 MB serverless limit. To upload up to 100 MB, set renderServerUrl in App.tsx or compress the file under 4.5 MB.`;
      reject(new Error(msg));
      return;
    }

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
    if (isConfiguredValue(cfg.githubUsername)) {
      xhr.setRequestHeader('x-github-username', toAsciiHeader(cfg.githubUsername));
    }
    if (isConfiguredValue(cfg.githubRepoId)) {
      xhr.setRequestHeader('x-github-repo', toAsciiHeader(cfg.githubRepoId));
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
      if (xhr.status === 413) {
        reject(
          new Error(
            isCustomServer
              ? 'File exceeds the 100 MB backend upload limit.'
              : "File exceeds Vercel's 4.5 MB serverless upload limit. To upload up to 100 MB, set renderServerUrl in App.tsx or compress the file under 4.5 MB."
          )
        );
        return;
      }
      const contentType = (xhr.getResponseHeader('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) {
        reject(new Error('Storage upload endpoint is unavailable. Ensure GITHUB_SECRET_TOKEN is set on the server.'));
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
        reject(new Error('Storage upload returned an unexpected response.'));
      }
    };

    xhr.onerror = () => {
      stopTimer();
      reject(new Error('Network error while uploading file to SkillSwap Storage.'));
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
  syncCertificateToSupabase,
  syncCertificateToGithubRelease,
  verifyCertificateViaSupabaseRpc,
  type CertificateReleaseSyncResult,
} from '@/src/services/certificateReleaseService';
