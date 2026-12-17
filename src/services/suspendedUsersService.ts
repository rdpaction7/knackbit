import { auth } from '@/src/lib/firebase';
import { OWNER_EMAIL } from '@/src/lib/constants';
import {
  getPrivateCourseConfig,
  getSkillSwapConfig,
  isConfiguredValue,
} from '@/src/lib/appConfig';
import {
  SUSPENDED_USERS_ASSET_NAME,
  SUSPENDED_USERS_RELEASE_NAME,
  SUSPENDED_USERS_RELEASE_TAG,
  buildSuspendedUsersArchive,
  isUserInSuspendedArchive,
  parseSuspendedUsersArchive,
  type SuspendedUserRecord,
  type SuspendedUsersArchive,
} from '@/src/lib/suspendedUsers';

export interface SuspendedUsersSyncResult {
  ok: boolean;
  synced: boolean;
  skipped?: boolean;
  count: number;
  repo?: string;
  releaseTag?: string;
  releaseUrl?: string;
  assetName?: string;
  assetUrl?: string;
  reason?: string;
  error?: string;
}

function toAsciiHeader(value: string): string {
  return value.replace(/[^\x20-\x7E]/g, '').trim();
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

function resolveDirectGithubSettings(): {
  owner: string;
  candidateRepos: string[];
  pat: string;
} {
  const privCfg = getPrivateCourseConfig();
  const skillCfg = getSkillSwapConfig();

  const owner = (
    (isConfiguredValue(privCfg.githubOwner) ? privCfg.githubOwner : '') ||
    (isConfiguredValue(skillCfg.githubUsername) ? skillCfg.githubUsername : '')
  ).trim();

  const pat = toAsciiHeader(
    (isConfiguredValue(privCfg.githubPatPlaceholder) ? privCfg.githubPatPlaceholder : '') ||
      (isConfiguredValue(skillCfg.githubPatToken) ? skillCfg.githubPatToken : '')
  );

  const candidateRepos = Array.from(
    new Set(
      [
        isConfiguredValue(privCfg.privateCourseRepo) ? privCfg.privateCourseRepo.trim() : '',
        isConfiguredValue(privCfg.thumbnailsRepo) ? privCfg.thumbnailsRepo.trim() : '',
        isConfiguredValue(skillCfg.githubRepoId) ? skillCfg.githubRepoId.trim() : '',
      ].filter(Boolean)
    )
  );

  return { owner, candidateRepos, pat };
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

async function readArchiveFromGithubDirect(): Promise<SuspendedUsersArchive | null> {
  const { owner, candidateRepos, pat } = resolveDirectGithubSettings();
  if (!owner || candidateRepos.length === 0 || !pat) {
    return null;
  }

  const ghHeaders: Record<string, string> = {
    Authorization: `Bearer ${pat}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  for (const repo of candidateRepos) {
    try {
      const releaseRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/releases/tags/${encodeURIComponent(SUSPENDED_USERS_RELEASE_TAG)}`,
        { headers: ghHeaders }
      );
      if (!releaseRes.ok) continue;
      const release = await readJsonSafely<{
        assets?: Array<{ id: number; name: string; url?: string; browser_download_url?: string }>;
      }>(releaseRes);
      const asset = (release?.assets || []).find((a) => a.name === SUSPENDED_USERS_ASSET_NAME);
      if (!asset) return null;

      try {
        const assetApiRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
            repo
          )}/releases/assets/${asset.id}`,
          {
            headers: {
              Authorization: `Bearer ${pat}`,
              Accept: 'application/octet-stream',
            },
          }
        );
        if (assetApiRes.ok) {
          const parsed = parseSuspendedUsersArchive(await assetApiRes.text());
          if (parsed) return parsed;
        }
      } catch {
        // Fallback to browser_download_url for public repos
      }

      if (asset.browser_download_url) {
        try {
          const dlRes = await fetch(asset.browser_download_url);
          if (dlRes.ok) {
            const parsed = parseSuspendedUsersArchive(await dlRes.text());
            if (parsed) return parsed;
          }
        } catch {
          // Ignore browser CORS failure on direct asset download
        }
      }
    } catch {
      // Try next repo
    }
  }

  return null;
}

export async function checkAccountSuspendedViaGithub(identity: {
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
      const { pat } = resolveDirectGithubSettings();
      const headers: Record<string, string> = {
        Authorization: `Bearer ${idToken}`,
      };
      if (pat) {
        headers['x-github-pat'] = pat;
      }
      const res = await fetch(getSuspendedApiUrl('/api/users/suspended'), { headers });
      const data = await readJsonSafely<{ ok?: boolean; isSuspended?: boolean }>(res);
      if (data && typeof data.isSuspended === 'boolean') {
        return data.isSuspended;
      }
    } catch {
      // Fall back to direct GitHub Release check on static hosting
    }
  }

  const archive = await readArchiveFromGithubDirect();
  return isUserInSuspendedArchive(archive, identity);
}

async function syncSuspendedDirectGithubFallback(
  records: Array<Partial<SuspendedUserRecord> & { uid: string }>,
  actorLabel: string
): Promise<SuspendedUsersSyncResult> {
  const { owner, candidateRepos, pat } = resolveDirectGithubSettings();
  const archive = buildSuspendedUsersArchive(records, actorLabel);

  if (!owner || candidateRepos.length === 0 || !pat) {
    return {
      ok: true,
      synced: false,
      skipped: true,
      count: archive.count,
      reason: 'GitHub Release placeholders in App.tsx are not configured.',
    };
  }

  const ghHeaders: Record<string, string> = {
    Authorization: `Bearer ${pat}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  interface GithubReleaseInfo {
    id: number;
    tag_name: string;
    html_url?: string;
    upload_url: string;
    assets?: Array<{ id: number; name: string }>;
  }

  let lastError = 'Could not access or create suspended-users GitHub Release.';
  for (const repo of candidateRepos) {
    try {
      let release: GithubReleaseInfo | null = null;
      const lookupRes = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/releases/tags/${encodeURIComponent(SUSPENDED_USERS_RELEASE_TAG)}`,
        { headers: ghHeaders }
      );

      if (lookupRes.ok) {
        release = await readJsonSafely<GithubReleaseInfo>(lookupRes);
      } else if (lookupRes.status === 404) {
        const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/releases`;
        const createPayload = {
          tag_name: SUSPENDED_USERS_RELEASE_TAG,
          name: SUSPENDED_USERS_RELEASE_NAME,
          body: 'Automated archive of suspended KnackBit user accounts.',
          draft: false,
          prerelease: false,
        };
        let createRes = await fetch(releasesUrl, {
          method: 'POST',
          headers: { ...ghHeaders, 'Content-Type': 'application/json' },
          body: JSON.stringify(createPayload),
        });

        if (createRes.status === 422) {
          const initRes = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
              repo
            )}/contents/README.md`,
            {
              method: 'PUT',
              headers: { ...ghHeaders, 'Content-Type': 'application/json' },
              body: JSON.stringify({
                message: 'Initialize KnackBit Storage Repository',
                content: btoa('# KnackBit Storage\n'),
              }),
            }
          );
          if (initRes.ok) {
            createRes = await fetch(releasesUrl, {
              method: 'POST',
              headers: { ...ghHeaders, 'Content-Type': 'application/json' },
              body: JSON.stringify(createPayload),
            });
          }
        }

        if (createRes.ok) {
          release = await readJsonSafely<GithubReleaseInfo>(createRes);
        } else {
          lastError = `Could not create release in ${owner}/${repo} (${createRes.status}).`;
        }
      } else {
        lastError = `Could not reach ${owner}/${repo} (${lookupRes.status}).`;
      }

      if (!release?.upload_url) continue;

      const existingAsset = (release.assets || []).find((a) => a.name === SUSPENDED_USERS_ASSET_NAME);
      if (existingAsset) {
        await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
            repo
          )}/releases/assets/${existingAsset.id}`,
          { method: 'DELETE', headers: ghHeaders }
        ).catch(() => {});
      }

      const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
      const uploadRes = await fetch(`${uploadBase}?name=${encodeURIComponent(SUSPENDED_USERS_ASSET_NAME)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${pat}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify(archive, null, 2),
      });
      const uploaded = await readJsonSafely<{ id?: number; name?: string; browser_download_url?: string }>(uploadRes);
      if (uploadRes.ok && uploaded?.id) {
        return {
          ok: true,
          synced: true,
          count: archive.count,
          repo: `${owner}/${repo}`,
          releaseTag: SUSPENDED_USERS_RELEASE_TAG,
          releaseUrl:
            release.html_url ||
            `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(
              repo
            )}/releases/tag/${encodeURIComponent(SUSPENDED_USERS_RELEASE_TAG)}`,
          assetName: uploaded.name || SUSPENDED_USERS_ASSET_NAME,
          assetUrl: uploaded.browser_download_url || '',
        };
      }
      lastError = `Failed to upload ${SUSPENDED_USERS_ASSET_NAME} to ${owner}/${repo} (${uploadRes.status}).`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    synced: false,
    count: archive.count,
    error: lastError,
  };
}

export async function syncSuspendedUsersToGithub(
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
  const { pat } = resolveDirectGithubSettings();

  try {
    const idToken = await user.getIdToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    };
    if (pat) {
      headers['x-github-pat'] = pat;
    }
    const res = await fetch(getSuspendedApiUrl('/api/users/suspended'), {
      method: 'POST',
      headers,
      body: JSON.stringify(
        suspendedRecords ? { suspendedUsers: archive.suspendedUsers } : {}
      ),
    });
    const data = await readJsonSafely<SuspendedUsersSyncResult>(res);
    if (data) {
      if (res.ok && data.synced) return data;
      if (res.ok && data.skipped) {
        return await syncSuspendedDirectGithubFallback(archive.suspendedUsers, actorLabel);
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
    // Fall back to direct GitHub Release upload on static hosting
  }

  return syncSuspendedDirectGithubFallback(archive.suspendedUsers, actorLabel);
}
