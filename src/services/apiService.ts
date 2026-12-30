import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { OWNER_EMAIL } from '@/src/lib/constants';
import { getSkillSwapConfig, isConfiguredValue } from '@/src/lib/appConfig';
import { adminExecuteCommandViaFirestore } from '@/src/services/firestoreService';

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
  return (rawUrl || '').trim();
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
  return {
    Authorization: `Bearer ${token}`,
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
  return {
    ready: false,
    tokenConfigured: false,
    maxFileSizeMb: 100,
  };
}

export const getRenderUploadStatus = getStorageStatus;

export async function uploadMediaWithProgress(
  _file: File,
  _onProgress: (pct: number) => void
): Promise<{ url: string; filename: string; size: number }> {
  throw new Error('Legacy GitHub storage has been removed. Use Internet Archive (CF Proxy) or Backblaze B2 storage.');
}

export const uploadToRenderWithProgress = uploadMediaWithProgress;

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
  verifyCertificateViaSupabaseRpc,
  type CertificateReleaseSyncResult,
} from '@/src/services/certificateReleaseService';
