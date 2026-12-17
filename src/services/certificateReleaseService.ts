import { auth } from '@/src/lib/firebase';
import {
  getCertificateStorageConfig,
  getSkillSwapConfig,
  isConfiguredValue,
} from '@/src/lib/appConfig';
import { buildCertificateReleasePayload } from '@/src/lib/certificates';
import type { Certificate } from '@/src/types';

export interface CertificateReleaseSyncResult {
  ok: boolean;
  synced?: boolean;
  skipped?: boolean;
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

function getCertificateApiUrl(endpointPath: string): string {
  const certCfg = getCertificateStorageConfig();
  if (isConfiguredValue(certCfg.vercelApiBaseUrl)) {
    const base = certCfg.vercelApiBaseUrl.trim().replace(/\/+$/, '');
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

async function syncCertificateDirectGithubFallback(
  cert: Certificate,
  oldCertificateCode?: string
): Promise<CertificateReleaseSyncResult> {
  const certCfg = getCertificateStorageConfig();
  const skillCfg = getSkillSwapConfig();
  const owner = (
    (isConfiguredValue(certCfg.githubOwner) ? certCfg.githubOwner : skillCfg.githubUsername) || ''
  ).trim();
  const repo = (
    (isConfiguredValue(certCfg.certificateRepo) ? certCfg.certificateRepo : skillCfg.githubRepoId) || ''
  ).trim();
  const pat = isConfiguredValue(skillCfg.githubPatToken) ? toAsciiHeader(skillCfg.githubPatToken) : '';
  const releaseTag =
    (isConfiguredValue(certCfg.releaseTag) ? certCfg.releaseTag : 'knackbit-certificates')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '-') || 'knackbit-certificates';
  const releaseName = (
    isConfiguredValue(certCfg.releaseName) ? certCfg.releaseName : 'KnackBit Verified Certificates'
  ).trim();

  if (!owner || !repo || !pat) {
    return {
      ok: true,
      synced: false,
      skipped: true,
      reason: 'GitHub Release placeholders are not configured.',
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

  let release: GithubReleaseInfo | null = null;

  const lookupRes = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/releases/tags/${encodeURIComponent(releaseTag)}`,
    { headers: ghHeaders }
  );

  if (lookupRes.ok) {
    release = await readJsonSafely<GithubReleaseInfo>(lookupRes);
  } else if (lookupRes.status === 404) {
    const releasesUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/releases`;
    const createPayload = {
      tag_name: releaseTag,
      name: releaseName,
      body: 'Automated archive of verified KnackBit course completion certificate details (no PII).',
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
            message: 'Initialize KnackBit Certificates Repository',
            content: btoa('# KnackBit Storage & Verified Certificates\n'),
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
    }
  }

  if (!release?.upload_url) {
    return {
      ok: false,
      synced: false,
      error: `Could not access or create GitHub Release "${releaseTag}" in ${owner}/${repo}.`,
    };
  }

  const payload = buildCertificateReleasePayload(cert);
  const assetName = `${cert.certificateCode}.json`;
  const existingAsset = (release.assets || []).find((a) => a.name === assetName);
  if (existingAsset) {
    await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/releases/assets/${existingAsset.id}`,
      { method: 'DELETE', headers: ghHeaders }
    ).catch(() => {});
  }
  if (oldCertificateCode && oldCertificateCode !== cert.certificateCode) {
    const oldAsset = (release.assets || []).find((a) => a.name === `${oldCertificateCode}.json`);
    if (oldAsset) {
      await fetch(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/releases/assets/${oldAsset.id}`,
        { method: 'DELETE', headers: ghHeaders }
      ).catch(() => {});
    }
  }

  const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
  const uploadRes = await fetch(`${uploadBase}?name=${encodeURIComponent(assetName)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify(payload, null, 2),
  });
  const uploaded = await readJsonSafely<{ id?: number; name?: string; browser_download_url?: string }>(uploadRes);
  if (!uploadRes.ok || !uploaded?.id) {
    return {
      ok: false,
      synced: false,
      error: `Failed to save ${assetName} to GitHub Release (${uploadRes.status}).`,
    };
  }

  return {
    ok: true,
    synced: true,
    repo: `${owner}/${repo}`,
    releaseTag,
    releaseUrl:
      release.html_url ||
      `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/tag/${encodeURIComponent(
        releaseTag
      )}`,
    assetName: uploaded.name || assetName,
    assetUrl: uploaded.browser_download_url || '',
  };
}

export async function syncCertificateToGithubRelease(
  cert: Certificate,
  oldCertificateCode?: string
): Promise<CertificateReleaseSyncResult> {
  const user = auth?.currentUser;
  if (!user) {
    return {
      ok: true,
      synced: false,
      skipped: true,
      reason: 'Sign-in required to sync certificate release.',
    };
  }

  const payload = buildCertificateReleasePayload(cert);
  const skillCfg = getSkillSwapConfig();
  try {
    const idToken = await user.getIdToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    };
    if (isConfiguredValue(skillCfg.githubPatToken)) {
      headers['x-github-pat'] = toAsciiHeader(skillCfg.githubPatToken);
    }
    const res = await fetch(getCertificateApiUrl('/api/certificates/release'), {
      method: 'POST',
      headers,
      body: JSON.stringify({
        certificate: payload,
        ...(oldCertificateCode ? { oldCertificateCode } : {}),
      }),
    });
    const data = await readJsonSafely<CertificateReleaseSyncResult>(res);
    if (data) {
      if (res.ok && data.synced) return data;
      if (res.ok && data.skipped) {
        return await syncCertificateDirectGithubFallback(cert, oldCertificateCode);
      }
      if (!res.ok) {
        return {
          ok: false,
          synced: false,
          error: data.error || `Certificate release sync failed (${res.status}).`,
        };
      }
      return data;
    }
  } catch {
    // Fall through to direct GitHub Releases fallback on static hosting
  }

  try {
    return await syncCertificateDirectGithubFallback(cert, oldCertificateCode);
  } catch (err) {
    return {
      ok: false,
      synced: false,
      error: err instanceof Error ? err.message : 'Unable to sync certificate to GitHub Release.',
    };
  }
}
