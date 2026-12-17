import { auth } from '@/src/lib/firebase';
import { OWNER_EMAIL } from '@/src/lib/constants';
import {
  getPrivateCourseConfig,
  getSkillSwapConfig,
  isConfiguredValue,
} from '@/src/lib/appConfig';
import {
  buildSuspendedUsersArchive,
  type SuspendedUserRecord,
} from '@/src/lib/suspendedUsers';
import {
  callSupabaseEdgeFunction,
  callSupabaseRpc,
  isSupabaseClientConfigured,
} from '@/src/lib/supabaseConfig';

export interface SuspendedUsersSyncResult {
  ok: boolean;
  synced: boolean;
  skipped?: boolean;
  count: number;
  storage?: string;
  reason?: string;
  error?: string;
}

function getSuspendedApiUrl(endpointPath: string): string {
  const privCfg = getPrivateCourseConfig();
  if (isConfiguredValue(privCfg.vercelApiBaseUrl)) {
    const base = privCfg.vercelApiBaseUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  const skillCfg = getSkillSwapConfig();
  if (isConfiguredValue(skillCfg.renderServerUrl)) {
    const base = skillCfg.renderServerUrl.trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(base)) {
      return `${base}${endpointPath}`;
    }
  }
  return endpointPath;
}

async function readJsonSafely<T>(res: Response): Promise<T | null> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Checks suspended status FIRST via backend (`/api/users/suspended`, which calls Supabase RPC `is_user_suspended`),
 * with direct Supabase RPC `is_user_suspended` fallback if static hosting has `VITE_SUPABASE_*` configured.
 */
export async function checkAccountSuspendedViaSupabase(identity: {
  uid: string;
  email: string;
}): Promise<boolean> {
  const cleanEmail = (identity.email || '').trim().toLowerCase();
  if (cleanEmail === OWNER_EMAIL) {
    return false;
  }

  const currentUser = auth?.currentUser;
  if (currentUser) {
    try {
      const idToken = await currentUser.getIdToken();
      const res = await fetch(getSuspendedApiUrl('/api/users/suspended'), {
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = await readJsonSafely<{ ok?: boolean; isSuspended?: boolean }>(res);
      if (data && typeof data.isSuspended === 'boolean') {
        return data.isSuspended;
      }
    } catch {
      // Fall back to direct Supabase RPC check if /api is unavailable
    }
  }

  if (isSupabaseClientConfigured()) {
    try {
      const rpcRes = await callSupabaseRpc<boolean>('is_user_suspended', {
        p_uid: identity.uid,
        p_email: cleanEmail,
      });
      if (rpcRes.ok && rpcRes.data === true) {
        return true;
      }
    } catch {
      // Ignore network fallback failure
    }
  }

  return false;
}

export const checkAccountSuspendedViaGithub = checkAccountSuspendedViaSupabase;

/**
 * Writes the active suspended users list via Supabase Edge Function (`knackbit-sync`).
 */
export async function syncSuspendedUsersToSupabase(
  suspendedRecords?: Array<Partial<SuspendedUserRecord> & { uid: string }>
): Promise<SuspendedUsersSyncResult> {
  const user = auth?.currentUser;
  if (!user) {
    return {
      ok: true,
      synced: false,
      skipped: true,
      count: 0,
      reason: 'Sign in required to sync suspended users list.',
    };
  }

  const actorLabel = user.email || user.uid;
  const archive = buildSuspendedUsersArchive(suspendedRecords || [], actorLabel);

  try {
    const idToken = await user.getIdToken();
    const res = await fetch(getSuspendedApiUrl('/api/users/suspended'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        suspendedRecords ? { suspendedUsers: archive.suspendedUsers } : {}
      ),
    });
    const data = await readJsonSafely<SuspendedUsersSyncResult>(res);
    if (data) {
      if (res.ok && data.synced) return data;
      if (res.ok && data.skipped && isSupabaseClientConfigured()) {
        const edgeRes = await callSupabaseEdgeFunction<SuspendedUsersSyncResult>(
          'knackbit-sync',
          {
            action: 'sync_suspended_users',
            suspendedUsers: archive.suspendedUsers,
            updatedBy: actorLabel,
          },
          idToken
        );
        if (edgeRes.ok) {
          return {
            ok: true,
            synced: true,
            count: edgeRes.data?.count ?? archive.count,
            storage: 'supabase',
          };
        }
        return {
          ok: false,
          synced: false,
          count: archive.count,
          error: edgeRes.error,
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          synced: false,
          count: archive.count,
          error: data.error || `Failed to sync suspended users list (${res.status}).`,
        };
      }
      return data;
    }
  } catch {
    // Fall back to direct Supabase Edge Function if /api is unavailable
  }

  if (isSupabaseClientConfigured()) {
    try {
      const idToken = await user.getIdToken();
      const edgeRes = await callSupabaseEdgeFunction<SuspendedUsersSyncResult>(
        'knackbit-sync',
        {
          action: 'sync_suspended_users',
          suspendedUsers: archive.suspendedUsers,
          updatedBy: actorLabel,
        },
        idToken
      );
      if (edgeRes.ok) {
        return {
          ok: true,
          synced: true,
          count: edgeRes.data?.count ?? archive.count,
          storage: 'supabase',
        };
      }
      return {
        ok: false,
        synced: false,
        count: archive.count,
        error: edgeRes.error,
      };
    } catch (err) {
      return {
        ok: false,
        synced: false,
        count: archive.count,
        error: err instanceof Error ? err.message : 'Unable to sync suspended users to Supabase.',
      };
    }
  }

  return {
    ok: true,
    synced: false,
    skipped: true,
    count: archive.count,
    reason: 'Supabase environment variables are not configured.',
  };
}

export const syncSuspendedUsersToGithub = syncSuspendedUsersToSupabase;
