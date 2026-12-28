/**
 * Cloudflare Worker for SkillSwap 1-Request Large File Uploads (Up to 100 MB Free / 500 MB Paid)
 *
 * Why Cloudflare Workers?
 * - Vercel Serverless Functions enforce a strict 4.5 MB request body limit.
 * - Cloudflare Workers stream incoming bytes directly to GitHub Releases in 1 request.
 * - Public assets (thumbnails, avatars, certificates) go to `PUBLIC_REPO` ("Skillswpa").
 * - Private assets (course videos, PDFs, ZIPs, audio & SkillSwapper demo videos) go to `PRIVATE_COURSE_REPO` ("course").
 * - Auto-rolls over to a new GitHub Release (`-v2`, `-v3`, ...) once the active release hits 1,000 items.
 *
 * Setup:
 * 1. Cloudflare Dashboard -> Workers & Pages -> Create Application -> Create Worker.
 * 2. Paste this entire TypeScript file into the Worker editor and Deploy.
 * 3. In Settings -> Variables & Secrets:
 *    - Secret:   GITHUB_SECRET_TOKEN = <GitHub PAT with repo read/write access>
 *    - Optional: GITHUB_OWNER = "rdpaction7"
 *    - Optional: PRIVATE_COURSE_REPO = "course"
 *    - Optional: PUBLIC_REPO = "Skillswpa"
 * 4. Copy your worker URL (e.g. https://skillswap-uploader.<subdomain>.workers.dev).
 * 5. Set VITE_CLOUDFLARE_WORKER_URL in your frontend env or cloudflareWorkerUrl in src/App.tsx.
 */

export interface Env {
  GITHUB_SECRET_TOKEN: string;
  GITHUB_OWNER?: string;
  PRIVATE_COURSE_REPO?: string;
  PUBLIC_REPO?: string;
}

interface GithubAsset {
  id: number;
  name: string;
  size: number;
  content_type: string;
  created_at: string;
  updated_at: string;
  browser_download_url: string;
}

interface GithubRelease {
  id: number;
  tag_name: string;
  name: string;
  upload_url: string;
  assets?: GithubAsset[];
}

const MAX_RELEASE_ASSETS = 1000;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv)$/i;

const ALLOWED_ORIGINS = [
  'https://skillswap.is-a.dev',
  'https://www.skillswap.is-a.dev',
  'https://knackbit.is-a.dev',
  'http://localhost:3000',
  'http://localhost:5173',
];

function getCorsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get('Origin') || '';
  const isAllowed =
    ALLOWED_ORIGINS.includes(origin) ||
    origin.endsWith('.is-a.dev') ||
    origin.endsWith('.vercel.app');
  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, x-course-id, x-file-name, x-course-title, x-asset-id, x-public-kind, x-certificate-code, x-skill-demo, x-github-username, x-github-repo',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(data: unknown, status = 200, corsHeaders: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

function decodeHeaderValue(raw: string | null, fallback = ''): string {
  if (!raw) return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function sanitizeFilename(raw: string): string {
  const clean = (raw || 'course_file.bin')
    .split(/[\\/]/)
    .pop()!
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^\.+/, '');
  return clean || `file_${Date.now()}.bin`;
}

function inferKind(filename: string): 'zip' | 'pdf' | 'video' | 'audio' | 'image' | 'document' {
  const lower = filename.toLowerCase();
  if (/\.(zip|tgz|gz)$/.test(lower)) return 'zip';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.(mp4|webm|mov|m4v|mkv)$/.test(lower)) return 'video';
  if (/\.(mp3|wav|m4a|ogg)$/.test(lower)) return 'audio';
  if (/\.(png|jpe?g|webp)$/.test(lower)) return 'image';
  return 'document';
}

function inferMime(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'mp4':
      return 'video/mp4';
    case 'webm':
      return 'video/webm';
    case 'mov':
      return 'video/quicktime';
    case 'm4v':
      return 'video/x-m4v';
    case 'mkv':
      return 'video/x-matroska';
    case 'pdf':
      return 'application/pdf';
    case 'zip':
      return 'application/zip';
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
      return 'audio/mp4';
    case 'ogg':
      return 'audio/ogg';
    default:
      return 'application/octet-stream';
  }
}

function extractCallerFromBearer(request: Request): { token: string; uid: string } | null {
  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) return null;
  const token = match[1].trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { sub?: string; user_id?: string; exp?: number };
    if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now() - 60_000) {
      return null;
    }
    const uid = String(payload.sub || payload.user_id || '').trim();
    if (!uid || !SAFE_ID_RE.test(uid)) return null;
    return { token, uid };
  } catch {
    return null;
  }
}

function buildAssetPrefix(): string {
  const hex = crypto.randomUUID().replace(/-/g, '').slice(0, 6);
  return `${Date.now()}_${hex}__`;
}

function buildPrivateDownloadUrl(courseId: string, assetId: number, displayName: string): string {
  return `/api/course-files/download?courseId=${encodeURIComponent(courseId)}&assetId=${encodeURIComponent(
    String(assetId)
  )}&filename=${encodeURIComponent(displayName)}`;
}

async function githubFetch(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  const url = path.startsWith('https://') ? path : `https://api.github.com${path}`;
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/vnd.github+json');
  headers.set('X-GitHub-Api-Version', '2022-11-28');
  headers.set('User-Agent', 'SkillSwap-Cloudflare-Worker');
  return fetch(url, { ...init, headers });
}

async function listRepoReleases(env: Env, repo: string): Promise<GithubRelease[]> {
  const owner = env.GITHUB_OWNER || 'rdpaction7';
  const token = env.GITHUB_SECRET_TOKEN;
  const all: GithubRelease[] = [];

  for (let page = 1; page <= 10; page += 1) {
    const res = await githubFetch(`/repos/${owner}/${repo}/releases?per_page=100&page=${page}`, token);
    if (!res.ok) break;
    const batch = (await res.json()) as GithubRelease[];
    if (!Array.isArray(batch) || batch.length === 0) break;
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

async function createRelease(
  env: Env,
  repo: string,
  tag: string,
  title: string,
  meta: Record<string, unknown>
): Promise<GithubRelease> {
  const owner = env.GITHUB_OWNER || 'rdpaction7';
  const token = env.GITHUB_SECRET_TOKEN;

  const payload = JSON.stringify({
    tag_name: tag,
    name: title.slice(0, 120),
    body: JSON.stringify(meta),
    draft: false,
    prerelease: false,
  });

  let createRes = await githubFetch(`/repos/${owner}/${repo}/releases`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
  });

  // Initialize empty repo with README if no commits exist yet
  if (createRes.status === 422) {
    const initRes = await githubFetch(`/repos/${owner}/${repo}/contents/README.md`, token, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `Initialize SkillSwap storage in ${repo}`,
        content: btoa(`# SkillSwap Storage (${repo})\n`),
      }),
    });
    if (initRes.ok) {
      createRes = await githubFetch(`/repos/${owner}/${repo}/releases`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
    }
  }

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Failed to create GitHub release (${createRes.status}): ${errText.slice(0, 200)}`);
  }

  return (await createRes.json()) as GithubRelease;
}

async function getOrCreateRolloverRelease(
  env: Env,
  repo: string,
  baseTag: string,
  releaseTitle: string,
  meta: Record<string, unknown>
): Promise<GithubRelease> {
  const releases = await listRepoReleases(env, repo);
  const matching = releases.filter(
    (r) => r.tag_name === baseTag || r.tag_name.startsWith(`${baseTag}-v`)
  );

  let activeRelease: GithubRelease | null = null;
  let highestBucket = 1;

  for (const r of matching) {
    let bucket = 1;
    if (r.tag_name.startsWith(`${baseTag}-v`)) {
      const parsed = parseInt(r.tag_name.slice(`${baseTag}-v`.length), 10);
      if (!Number.isNaN(parsed) && parsed > 1) bucket = parsed;
    }
    if (bucket >= highestBucket) {
      highestBucket = bucket;
      activeRelease = r;
    }
  }

  if (activeRelease && (activeRelease.assets?.length ?? 0) < MAX_RELEASE_ASSETS) {
    return activeRelease;
  }

  if (activeRelease) {
    highestBucket += 1;
  }

  const existingTags = new Set(releases.map((r) => r.tag_name.toLowerCase()));
  let nextTag = highestBucket === 1 ? baseTag : `${baseTag}-v${highestBucket}`;
  while (existingTags.has(nextTag.toLowerCase())) {
    highestBucket += 1;
    nextTag = `${baseTag}-v${highestBucket}`;
  }

  const nextTitle = highestBucket === 1 ? releaseTitle : `${releaseTitle} · Part ${highestBucket}`;
  return createRelease(env, repo, nextTag, nextTitle, {
    ...meta,
    managedBy: 'skillswap',
    bucketNumber: highestBucket,
    maxAssetsPerRelease: MAX_RELEASE_ASSETS,
  });
}

async function streamUploadToRelease(params: {
  env: Env;
  repo: string;
  baseTag: string;
  releaseTitle: string;
  meta: Record<string, unknown>;
  assetName: string;
  contentType: string;
  body: ReadableStream<Uint8Array>;
}): Promise<{ release: GithubRelease; asset: GithubAsset }> {
  const { env, repo, baseTag, releaseTitle, meta, assetName, contentType, body } = params;
  const release = await getOrCreateRolloverRelease(env, repo, baseTag, releaseTitle, meta);

  const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
  const uploadUrl = `${uploadBase}?name=${encodeURIComponent(assetName.slice(0, 220))}`;

  const ghRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_SECRET_TOKEN}`,
      'Content-Type': contentType || 'application/octet-stream',
      'User-Agent': 'SkillSwap-Cloudflare-Worker',
      Accept: 'application/vnd.github+json',
    },
    body, // Direct 1-request stream from client -> GitHub Releases
  });

  if (!ghRes.ok) {
    const errText = await ghRes.text();
    throw new Error(`GitHub asset upload failed (${ghRes.status}): ${errText.slice(0, 240)}`);
  }

  const asset = (await ghRes.json()) as GithubAsset;
  return { release, asset };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const corsHeaders = getCorsHeaders(request);

    // 1. Handle CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    // 2. Status Check Endpoint
    if (pathname === '/api/course-files/status' || pathname === '/status' || pathname === '/') {
      return jsonResponse(
        {
          ok: true,
          service: 'SkillSwap Cloudflare Large File Uploader',
          maxPayloadLimit: '100 MB (Free) / 500 MB (Paid) · 1-Request Streaming to GitHub Releases',
          maxAssetsPerRelease: MAX_RELEASE_ASSETS,
          tokenConfigured: Boolean(env.GITHUB_SECRET_TOKEN),
          owner: env.GITHUB_OWNER || 'rdpaction7',
          privateCourseRepo: env.PRIVATE_COURSE_REPO || 'course',
          publicRepo: env.PUBLIC_REPO || 'Skillswpa',
        },
        200,
        corsHeaders
      );
    }

    if (!env.GITHUB_SECRET_TOKEN) {
      return jsonResponse(
        { error: 'GITHUB_SECRET_TOKEN is not configured on this Cloudflare Worker.' },
        500,
        corsHeaders
      );
    }

    // Require signed-in Firebase Bearer token on all upload endpoints
    const caller = extractCallerFromBearer(request);
    if (!caller) {
      return jsonResponse(
        { error: 'Valid Firebase Authorization Bearer token is required.' },
        401,
        corsHeaders
      );
    }

    // 3. SkillSwapper Demo Video Verification Upload (/api/course-files/skill-demo or /skill-demo)
    if (
      (pathname === '/api/course-files/skill-demo' || pathname === '/skill-demo') &&
      request.method === 'POST'
    ) {
      try {
        if (!request.body) {
          return jsonResponse({ error: 'Empty request body.' }, 400, corsHeaders);
        }

        const rawFilename = decodeHeaderValue(
          request.headers.get('x-file-name') || url.searchParams.get('filename'),
          `skill_demo_${Date.now()}.mp4`
        );
        const sanitizedName = sanitizeFilename(rawFilename);
        if (!VIDEO_EXT_RE.test(sanitizedName)) {
          return jsonResponse(
            { error: 'Skill demo must be a video file (MP4, WebM, MOV, M4V, or MKV).' },
            400,
            corsHeaders
          );
        }

        const courseId = `skill_demo_${caller.uid}`;
        const repo = env.PRIVATE_COURSE_REPO || 'course';
        const baseTag = `course-${courseId}`;
        const contentType =
          request.headers.get('content-type') || inferMime(sanitizedName);
        const uniqueAssetName = `${buildAssetPrefix()}${sanitizedName}`;

        const { release, asset } = await streamUploadToRelease({
          env,
          repo,
          baseTag,
          releaseTitle: `SkillSwapper Demo · ${caller.uid.slice(0, 12)}`,
          meta: { courseId, creatorId: caller.uid, kind: 'skill_demo' },
          assetName: uniqueAssetName,
          contentType,
          body: request.body,
        });

        return jsonResponse(
          {
            ok: true,
            courseId,
            repo,
            releaseTag: release.tag_name,
            file: {
              id: asset.id,
              name: asset.name,
              displayName: sanitizedName,
              size: asset.size,
              contentType: asset.content_type || contentType,
              kind: 'video',
              createdAt: asset.created_at,
              updatedAt: asset.updated_at,
              releaseTag: release.tag_name,
              url: buildPrivateDownloadUrl(courseId, asset.id, sanitizedName),
              browserDownloadUrl: asset.browser_download_url,
            },
          },
          200,
          corsHeaders
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Skill demo upload failed.' },
          500,
          corsHeaders
        );
      }
    }

    // 4. Private Course File Upload (/api/course-files/upload or /upload)
    if (
      (pathname === '/api/course-files/upload' || pathname === '/upload') &&
      request.method === 'POST'
    ) {
      try {
        if (!request.body) {
          return jsonResponse({ error: 'Empty request body.' }, 400, corsHeaders);
        }

        const courseId = (
          request.headers.get('x-course-id') ||
          url.searchParams.get('courseId') ||
          ''
        ).trim();
        if (!courseId || !SAFE_ID_RE.test(courseId)) {
          return jsonResponse(
            { error: 'Invalid or missing x-course-id header or courseId parameter.' },
            400,
            corsHeaders
          );
        }

        // Prevent writing into another member's private skill_demo release
        if (courseId.startsWith('skill_demo_') && courseId !== `skill_demo_${caller.uid}`) {
          return jsonResponse(
            { error: 'You cannot upload files into another member demo archive.' },
            403,
            corsHeaders
          );
        }

        const rawFilename = decodeHeaderValue(
          request.headers.get('x-file-name') || url.searchParams.get('filename'),
          `course_file_${Date.now()}.bin`
        );
        const courseTitle = decodeHeaderValue(request.headers.get('x-course-title'), 'Course Vault');
        const sanitizedName = sanitizeFilename(rawFilename);
        const uniqueAssetName = `${buildAssetPrefix()}${sanitizedName}`;
        const contentType = request.headers.get('content-type') || inferMime(sanitizedName);

        const repo = env.PRIVATE_COURSE_REPO || 'course';
        const baseTag = `course-${courseId}`;
        const releaseTitle = courseTitle
          ? `Course Vault · ${courseTitle.slice(0, 80)}`
          : `Course Vault · ${courseId}`;

        const { release, asset } = await streamUploadToRelease({
          env,
          repo,
          baseTag,
          releaseTitle,
          meta: { courseId, creatorId: caller.uid },
          assetName: uniqueAssetName,
          contentType,
          body: request.body,
        });

        return jsonResponse(
          {
            ok: true,
            courseId,
            repo,
            releaseTag: release.tag_name,
            file: {
              id: asset.id,
              name: asset.name,
              displayName: sanitizedName,
              size: asset.size,
              contentType: asset.content_type || contentType,
              kind: inferKind(sanitizedName),
              createdAt: asset.created_at,
              updatedAt: asset.updated_at,
              releaseTag: release.tag_name,
              url: buildPrivateDownloadUrl(courseId, asset.id, sanitizedName),
              browserDownloadUrl: asset.browser_download_url,
            },
          },
          200,
          corsHeaders
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Upload failed.' },
          500,
          corsHeaders
        );
      }
    }

    // 5. Public Image Upload: Thumbnails, Avatars & Certificates (/api/course-files/thumbnail or /thumbnail)
    if (
      (pathname === '/api/course-files/thumbnail' || pathname === '/thumbnail') &&
      request.method === 'POST'
    ) {
      try {
        if (!request.body) {
          return jsonResponse({ error: 'Empty request body.' }, 400, corsHeaders);
        }

        const rawKind = (request.headers.get('x-public-kind') || 'thumbnail').trim().toLowerCase();
        const publicKind =
          rawKind === 'certificate' || rawKind === 'avatar' ? rawKind : 'thumbnail';
        const rawFilename = decodeHeaderValue(
          request.headers.get('x-file-name'),
          `thumb_${Date.now()}.png`
        );
        const sanitizedName = sanitizeFilename(rawFilename);
        const hex = crypto.randomUUID().replace(/-/g, '').slice(0, 6);
        const uniqueAssetName = `${publicKind}_${Date.now()}_${hex}_${sanitizedName}`;
        const contentType = request.headers.get('content-type') || inferMime(sanitizedName);

        const repo = env.PUBLIC_REPO || 'Skillswpa';
        const baseTag =
          publicKind === 'certificate'
            ? 'skillswap-certificates'
            : publicKind === 'avatar'
            ? 'skillswap-avatars'
            : 'skillswap-thumbnails';
        const releaseTitle =
          publicKind === 'certificate'
            ? 'SkillSwap Certificate Images'
            : publicKind === 'avatar'
            ? 'SkillSwap Member Avatars'
            : 'SkillSwap Course Thumbnails';

        const { release, asset } = await streamUploadToRelease({
          env,
          repo,
          baseTag,
          releaseTitle,
          meta: { kind: publicKind, visibility: 'public', uploaderUid: caller.uid },
          assetName: uniqueAssetName,
          contentType,
          body: request.body,
        });

        return jsonResponse(
          {
            ok: true,
            url: asset.browser_download_url,
            filename: asset.name,
            assetId: asset.id,
            repo,
            releaseTag: release.tag_name,
            publicKind,
          },
          200,
          corsHeaders
        );
      } catch (err) {
        return jsonResponse(
          { error: err instanceof Error ? err.message : 'Public image upload failed.' },
          500,
          corsHeaders
        );
      }
    }

    return jsonResponse({ error: 'Endpoint not found.' }, 404, corsHeaders);
  },
};
