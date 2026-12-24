/**
 * Cloudflare Worker for SkillSwap 1-Request Large File Uploads (Up to 100 MB)
 *
 * Why Cloudflare Workers?
 * - Vercel Serverless Functions enforce a strict 4.5 MB request body limit.
 * - Cloudflare Workers Free plan allows up to 100 MB per request (Paid allows 500 MB).
 * - Full streaming support: Streams incoming file bytes directly to GitHub Releases without buffering in RAM.
 * - Single request: Client sends 1 request to this worker; worker streams directly to GitHub.
 *
 * Setup:
 * 1. Go to Cloudflare Dashboard -> Workers & Pages -> Create Application -> Create Worker.
 * 2. Paste this code into the Worker editor ("Quick Edit") and Save and Deploy.
 * 3. In Settings -> Variables, add your Secret:
 *    - GITHUB_SECRET_TOKEN = <your GitHub PAT with repo write access>
 *    Optional environment variables:
 *    - GITHUB_OWNER = "rdpaction7"
 *    - PRIVATE_COURSE_REPO = "course"
 *    - PUBLIC_REPO = "Skillswpa"
 * 4. Copy your worker URL (e.g. https://skillswap-uploader.<your-subdomain>.workers.dev).
 * 5. In your SkillSwap app (src/App.tsx), set:
 *    cloudflareWorkerUrl: "https://skillswap-uploader.<your-subdomain>.workers.dev"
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

const ALLOWED_ORIGINS = [
  'https://skillswap.is-a.dev',
  'https://www.skillswap.is-a.dev',
  'https://knackbit.is-a.dev',
  'http://localhost:3000',
  'http://localhost:5173',
];

function getCorsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get('Origin') || '';
  const isAllowed = ALLOWED_ORIGINS.includes(origin) || origin.endsWith('.is-a.dev') || origin.endsWith('.vercel.app');
  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, x-course-id, x-file-name, x-course-title, x-asset-id, x-public-kind, x-github-username, x-github-repo',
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

function sanitizeFilename(raw: string): string {
  const base = (raw || 'course_file.bin').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return base || `file_${Date.now()}.bin`;
}

function inferKind(filename: string): string {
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
    case 'mp4': return 'video/mp4';
    case 'webm': return 'video/webm';
    case 'mov': return 'video/quicktime';
    case 'pdf': return 'application/pdf';
    case 'zip': return 'application/zip';
    case 'png': return 'image/png';
    case 'jpg':
    case 'jpeg': return 'image/jpeg';
    case 'webp': return 'image/webp';
    case 'mp3': return 'audio/mpeg';
    case 'wav': return 'audio/wav';
    default: return 'application/octet-stream';
  }
}

async function githubFetch(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  const url = path.startsWith('https://') ? path : `https://api.github.com${path}`;
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  headers.set('Accept', 'application/vnd.github.v3+json');
  headers.set('User-Agent', 'SkillSwap-Cloudflare-Worker');

  return fetch(url, { ...init, headers });
}

async function getOrCreateRelease(
  env: Env,
  repo: string,
  baseTag: string,
  releaseTitle: string
): Promise<GithubRelease> {
  const owner = env.GITHUB_OWNER || 'rdpaction7';
  const token = env.GITHUB_SECRET_TOKEN;

  // 1. Fetch releases for this repo to see existing bucket tags
  const listRes = await githubFetch(`/repos/${owner}/${repo}/releases?per_page=100`, token);
  let releases: GithubRelease[] = [];
  if (listRes.ok) {
    releases = (await listRes.json()) as GithubRelease[];
  }

  // Find releases matching baseTag (e.g. "course-xyz", "course-xyz-v2", ...)
  const matching = releases.filter((r) => r.tag_name === baseTag || r.tag_name.startsWith(`${baseTag}-v`));

  // Determine current active bucket release
  let activeRelease: GithubRelease | null = null;
  let highestBucket = 1;

  for (const r of matching) {
    let num = 1;
    if (r.tag_name.startsWith(`${baseTag}-v`)) {
      const parsed = parseInt(r.tag_name.slice(`${baseTag}-v`.length), 10);
      if (!Number.isNaN(parsed)) num = parsed;
    }
    if (num >= highestBucket) {
      highestBucket = num;
      activeRelease = r;
    }
  }

  // Check 1000 items limit per release
  if (activeRelease) {
    const assetCount = activeRelease.assets?.length ?? 0;
    if (assetCount < 1000) {
      return activeRelease;
    }
    // Need rollover to next bucket
    highestBucket += 1;
  }

  const newTag = highestBucket === 1 ? baseTag : `${baseTag}-v${highestBucket}`;
  const newTitle = highestBucket === 1 ? releaseTitle : `${releaseTitle} (Part ${highestBucket})`;

  const createRes = await githubFetch(`/repos/${owner}/${repo}/releases`, token, {
    method: 'POST',
    body: JSON.stringify({
      tag_name: newTag,
      name: newTitle,
      body: JSON.stringify({ managedBy: 'skillswap', bucket: highestBucket, baseTag }),
      draft: false,
      prerelease: false,
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text();
    throw new Error(`Failed to create GitHub release (${createRes.status}): ${errText}`);
  }

  return (await createRes.json()) as GithubRelease;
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

    // 2. Status check endpoint
    if (pathname === '/api/course-files/status' || pathname === '/status' || pathname === '/') {
      return jsonResponse(
        {
          ok: true,
          service: 'SkillSwap Cloudflare Large File Uploader',
          maxPayloadLimit: '100 MB (Cloudflare Streaming Direct to GitHub Releases)',
          tokenConfigured: Boolean(env.GITHUB_SECRET_TOKEN),
          owner: env.GITHUB_OWNER || 'rdpaction7',
          privateRepo: env.PRIVATE_COURSE_REPO || 'course',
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

    // 3. Private Course File Upload (/api/course-files/upload or /upload)
    if (
      (pathname === '/api/course-files/upload' || pathname === '/upload') &&
      request.method === 'POST'
    ) {
      try {
        const courseId = request.headers.get('x-course-id') || url.searchParams.get('courseId');
        if (!courseId) {
          return jsonResponse({ error: 'Missing x-course-id header or courseId query parameter.' }, 400, corsHeaders);
        }

        const rawFilename = request.headers.get('x-file-name')
          ? decodeURIComponent(request.headers.get('x-file-name')!)
          : url.searchParams.get('filename') || `file_${Date.now()}.bin`;

        const courseTitle = request.headers.get('x-course-title')
          ? decodeURIComponent(request.headers.get('x-course-title')!)
          : 'Course Vault';

        const sanitizedName = sanitizeFilename(rawFilename);
        const uniqueAssetName = `${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${sanitizedName}`;
        const contentType = request.headers.get('content-type') || inferMime(sanitizedName);

        const owner = env.GITHUB_OWNER || 'rdpaction7';
        const repo = env.PRIVATE_COURSE_REPO || 'course';
        const baseTag = `course-${courseId}`;
        const releaseTitle = courseTitle ? `Course Vault · ${courseTitle.slice(0, 80)}` : `Course Vault · ${courseId}`;

        // Get or create release
        const release = await getOrCreateRelease(env, repo, baseTag, releaseTitle);

        // Direct Streaming to GitHub Releases Asset Upload URL
        const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
        const uploadUrl = `${uploadBase}?name=${encodeURIComponent(uniqueAssetName)}`;

        const ghUploadRes = await fetch(uploadUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.GITHUB_SECRET_TOKEN}`,
            'Content-Type': contentType,
            'User-Agent': 'SkillSwap-Cloudflare-Worker',
            Accept: 'application/vnd.github.v3+json',
          },
          body: request.body, // DIRECT STREAMING from client request
        });

        if (!ghUploadRes.ok) {
          const errBody = await ghUploadRes.text();
          return jsonResponse(
            { error: `GitHub asset upload failed (${ghUploadRes.status}): ${errBody}` },
            ghUploadRes.status,
            corsHeaders
          );
        }

        const asset = (await ghUploadRes.json()) as GithubAsset;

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
              url: asset.browser_download_url,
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

    // 4. Public Thumbnail Upload (/api/course-files/thumbnail or /thumbnail)
    if (
      (pathname === '/api/course-files/thumbnail' || pathname === '/thumbnail') &&
      request.method === 'POST'
    ) {
      try {
        const publicKind = request.headers.get('x-public-kind') || 'thumbnail';
        const rawFilename = request.headers.get('x-file-name')
          ? decodeURIComponent(request.headers.get('x-file-name')!)
          : `thumb_${Date.now()}.png`;

        const sanitizedName = sanitizeFilename(rawFilename);
        const uniqueAssetName = `${publicKind}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}_${sanitizedName}`;
        const contentType = request.headers.get('content-type') || inferMime(sanitizedName);

        const owner = env.GITHUB_OWNER || 'rdpaction7';
        const repo = env.PUBLIC_REPO || 'Skillswpa';
        const baseTag = publicKind === 'avatar' ? 'skillswap-avatars' : 'skillswap-thumbnails';
        const releaseTitle = publicKind === 'avatar' ? 'SkillSwap Avatars' : 'SkillSwap Course Thumbnails';

        const release = await getOrCreateRelease(env, repo, baseTag, releaseTitle);

        const uploadBase = release.upload_url.replace(/\{[^}]*\}/g, '');
        const uploadUrl = `${uploadBase}?name=${encodeURIComponent(uniqueAssetName)}`;

        const ghUploadRes = await fetch(uploadUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${env.GITHUB_SECRET_TOKEN}`,
            'Content-Type': contentType,
            'User-Agent': 'SkillSwap-Cloudflare-Worker',
            Accept: 'application/vnd.github.v3+json',
          },
          body: request.body,
        });

        if (!ghUploadRes.ok) {
          const errBody = await ghUploadRes.text();
          return jsonResponse({ error: `Upload failed: ${errBody}` }, ghUploadRes.status, corsHeaders);
        }

        const asset = (await ghUploadRes.json()) as GithubAsset;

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
          { error: err instanceof Error ? err.message : 'Thumbnail upload failed.' },
          500,
          corsHeaders
        );
      }
    }

    return jsonResponse({ error: 'Endpoint not found.' }, 404, corsHeaders);
  },
};
