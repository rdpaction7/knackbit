/**
 * SkillSwap — Private Internet Archive Proxy (Cloudflare Worker)
 *
 * Keeps your Internet Archive bucket name, origin URL, and S3 keys completely hidden
 * from users. Every upload, download, stream, and delete requires an HMAC-SHA256
 * signed token minted by the SkillSwap server that automatically expires after 2–3 hours.
 *
 * Required Cloudflare Worker Secrets / Variables (Dashboard -> Settings -> Variables & Secrets):
 *   - PROXY              (Secret)  64-char OpenSSL hex secret matching PROXY / CF_ARCHIVE_PROXY_SECRET on SkillSwap
 *   - ACCESS             (Secret)  Internet Archive S3 Access Key (https://archive.org/account/s3.php)
 *   - SECRET             (Secret)  Internet Archive S3 Secret Key
 *   - BUCKET             (Secret/Text) Your Internet Archive item identifier (e.g. skillswap-vault-01)
 * Optional Variables:
 *   - ALLOWED_ORIGINS    (Text)    Comma-separated origins, e.g. https://skillswap.is-a.dev,http://localhost:3000
 *   - MAX_TTL_SECONDS    (Text)    Hard cap on link lifetime (default: 10800 = 3 hours)
 * (Also supports legacy names: PROXY_SECRET, IA_ACCESS_KEY, IA_SECRET_KEY, IA_BUCKET)
 */

const DEFAULT_MAX_TTL_SECONDS = 10800; // 3 hours hard cap
const DEFAULT_RATE_LIMIT_PER_MIN = 240;
const SAFE_KEY_RE = /^(skill-demos|courses|swap-videos|thumbnails|avatars|certificates)\/[a-zA-Z0-9._/-]{1,260}$/;
const SAFE_BUCKET_RE = /^[a-z0-9][a-z0-9._-]{2,99}$/i;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Lightweight per-isolate IP burst limiter (mitigates rapid spam loops)
const ipHits = new Map();

function isRateLimited(ip, limitPerMin = DEFAULT_RATE_LIMIT_PER_MIN) {
  const now = Date.now();
  const windowMs = 60_000;
  let entry = ipHits.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (ipHits.size > 5000) {
      for (const [k, v] of ipHits) {
        if (now >= v.resetAt) ipHits.delete(k);
      }
    }
    entry = { count: 0, resetAt: now + windowMs };
    ipHits.set(ip, entry);
  }
  entry.count += 1;
  return entry.count > limitPerMin;
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const rawAllowed = (env.ALLOWED_ORIGINS || '').trim();
  let allowOrigin = '*';
  if (rawAllowed) {
    const allowedList = rawAllowed.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
    if (origin && allowedList.includes(origin.replace(/\/+$/, ''))) {
      allowOrigin = origin;
    } else if (allowedList.length > 0) {
      allowOrigin = allowedList[0];
    }
  }
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, HEAD, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Range, X-Upload-Filename',
    'Access-Control-Expose-Headers': 'Accept-Ranges, Content-Range, Content-Length, Content-Type, ETag',
    'Access-Control-Max-Age': '3600',
    Vary: 'Origin',
  };
}

function jsonReply(data, status, corsHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Referrer-Policy': 'no-referrer',
      ...corsHeaders,
    },
  });
}

function base64UrlToBytes(input) {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexToBytes(hex) {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function isSafeKey(key) {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('//') || trimmed.startsWith('/')) {
    return false;
  }
  return SAFE_KEY_RE.test(trimmed);
}

function encodeKeyPath(key) {
  return key.split('/').map((seg) => encodeURIComponent(seg)).join('/');
}

function sanitizeHeaderFilename(raw) {
  const base = String(raw || 'file').split(/[\\/]/).pop() || 'file';
  return base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 140) || 'file';
}

async function verifyToken(token, expectedMode, env) {
  const secret = String(env.PROXY || env.PROXY_SECRET || '').trim();
  if (!secret) {
    return { ok: false, status: 503, error: 'Proxy secret is not configured.' };
  }
  if (!token || typeof token !== 'string' || !token.includes('.')) {
    return { ok: false, status: 401, error: 'Missing or invalid access token.' };
  }

  const dotIdx = token.lastIndexOf('.');
  const payloadB64 = token.slice(0, dotIdx).trim();
  const sigHex = token.slice(dotIdx + 1).trim().toLowerCase();
  const sigBytes = hexToBytes(sigHex);
  if (!payloadB64 || !sigBytes || sigBytes.length !== 32) {
    return { ok: false, status: 401, error: 'Malformed access token.' };
  }

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const validSig = await crypto.subtle.verify(
    'HMAC',
    cryptoKey,
    sigBytes,
    textEncoder.encode(payloadB64)
  );
  if (!validSig) {
    return { ok: false, status: 403, error: 'Invalid token signature.' };
  }

  let payload;
  try {
    payload = JSON.parse(textDecoder.decode(base64UrlToBytes(payloadB64)));
  } catch {
    return { ok: false, status: 400, error: 'Corrupt token payload.' };
  }

  const now = Math.floor(Date.now() / 1000);
  const maxTtl = Math.max(300, Math.min(10800, Number(env.MAX_TTL_SECONDS) || DEFAULT_MAX_TTL_SECONDS));
  const exp = Number(payload?.e);
  if (!Number.isFinite(exp) || exp < now) {
    return { ok: false, status: 403, error: 'This link has expired. Reload the page to get a fresh link.' };
  }
  if (exp - now > maxTtl + 60) {
    return { ok: false, status: 403, error: 'Token lifetime exceeds maximum allowed TTL.' };
  }
  if (payload?.m !== expectedMode) {
    return { ok: false, status: 403, error: 'Token mode does not match this endpoint.' };
  }
  if (!isSafeKey(payload?.k)) {
    return { ok: false, status: 400, error: 'Invalid storage object key.' };
  }

  return {
    ok: true,
    key: payload.k.trim(),
    exp,
    remainingSec: Math.max(1, exp - now),
    filename: sanitizeHeaderFilename(payload.fn || payload.k.split('/').pop() || 'file'),
    disposition: payload.d === 'attachment' ? 'attachment' : 'inline',
    contentType: typeof payload.ct === 'string' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(payload.ct)
      ? payload.ct
      : '',
  };
}

function getIaConfig(env) {
  const bucket = String(env.BUCKET || env.IA_BUCKET || '').trim();
  const accessKey = String(env.ACCESS || env.IA_ACCESS_KEY || '').trim();
  const secretKey = String(env.SECRET || env.IA_SECRET_KEY || '').trim();
  const validBucket = SAFE_BUCKET_RE.test(bucket) ? bucket : '';
  return {
    bucket: validBucket,
    accessKey,
    secretKey,
    readReady: Boolean(validBucket),
    writeReady: Boolean(validBucket && accessKey && secretKey),
  };
}

async function handleRead(request, url, env, corsHeaders) {
  const token = url.searchParams.get('t') || '';
  const auth = await verifyToken(token, 'g', env);
  if (!auth.ok) return jsonReply({ ok: false, error: auth.error }, auth.status, corsHeaders);

  const ia = getIaConfig(env);
  if (!ia.readReady) {
    return jsonReply({ ok: false, error: 'Storage bucket is not configured.' }, 503, corsHeaders);
  }

  const upstreamUrl = `https://archive.org/download/${encodeURIComponent(ia.bucket)}/${encodeKeyPath(auth.key)}`;
  const reqHeaders = new Headers();
  const range = request.headers.get('Range');
  if (range) reqHeaders.set('Range', range);
  reqHeaders.set('User-Agent', 'SkillSwap-Proxy/1.0');

  // Follow IA redirects server-side so archive.org hostnames never leak to the browser
  let upstream = await fetch(upstreamUrl, {
    method: request.method === 'HEAD' ? 'HEAD' : 'GET',
    headers: reqHeaders,
    redirect: 'follow',
  });

  if (upstream.status === 404) {
    // Fallback check against S3 origin in case a brand-new upload is still indexing on /download/
    const s3Url = `https://s3.us.archive.org/${encodeURIComponent(ia.bucket)}/${encodeKeyPath(auth.key)}`;
    if (ia.accessKey && ia.secretKey) {
      reqHeaders.set('Authorization', `LOW ${ia.accessKey}:${ia.secretKey}`);
    }
    upstream = await fetch(s3Url, {
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: reqHeaders,
      redirect: 'follow',
    });
  }

  if (!upstream.ok && upstream.status !== 206) {
    return jsonReply(
      { ok: false, error: `Upstream file unavailable (HTTP ${upstream.status}).` },
      upstream.status === 404 ? 404 : 502,
      corsHeaders
    );
  }

  const respHeaders = new Headers(corsHeaders);
  const contentType = upstream.headers.get('Content-Type') || auth.contentType || 'application/octet-stream';
  respHeaders.set('Content-Type', contentType);
  respHeaders.set('Content-Disposition', `${auth.disposition}; filename="${auth.filename}"`);
  respHeaders.set('X-Content-Type-Options', 'nosniff');
  respHeaders.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  respHeaders.set('Referrer-Policy', 'no-referrer');
  respHeaders.set('Cache-Control', `private, max-age=${Math.min(3600, auth.remainingSec)}`);

  const acceptRanges = upstream.headers.get('Accept-Ranges');
  respHeaders.set('Accept-Ranges', acceptRanges || 'bytes');
  const contentLength = upstream.headers.get('Content-Length');
  if (contentLength) respHeaders.set('Content-Length', contentLength);
  const contentRange = upstream.headers.get('Content-Range');
  if (contentRange) respHeaders.set('Content-Range', contentRange);

  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
}

async function handleUpload(request, url, env, corsHeaders) {
  const token = url.searchParams.get('t') || '';
  const auth = await verifyToken(token, 'p', env);
  if (!auth.ok) return jsonReply({ ok: false, error: auth.error }, auth.status, corsHeaders);

  const ia = getIaConfig(env);
  if (!ia.writeReady) {
    return jsonReply({ ok: false, error: 'Internet Archive credentials are not configured on Worker.' }, 503, corsHeaders);
  }

  const s3Url = `https://s3.us.archive.org/${encodeURIComponent(ia.bucket)}/${encodeKeyPath(auth.key)}`;
  const contentType = request.headers.get('Content-Type') || auth.contentType || 'application/octet-stream';
  const contentLength = request.headers.get('Content-Length');

  const putHeaders = new Headers({
    Authorization: `LOW ${ia.accessKey}:${ia.secretKey}`,
    'Content-Type': contentType,
    'x-amz-auto-make-bucket': '1',
    'x-archive-meta-collection': 'opensource_media',
    'x-archive-meta-mediatype': 'data',
    'x-archive-meta-noindex': 'true',
    'x-archive-queue-derive': '0',
    'x-archive-size-hint': contentLength || '0',
  });
  if (contentLength) putHeaders.set('Content-Length', contentLength);

  const upstream = await fetch(s3Url, {
    method: 'PUT',
    headers: putHeaders,
    body: request.body,
  });

  if (!upstream.ok) {
    const upstreamBody = await upstream.text().catch(() => '');
    const codeMatch = upstreamBody.match(/<Code>([^<]+)<\/Code>/i)?.[1]?.trim();
    const msgMatch = upstreamBody.match(/<Message>([^<]+)<\/Message>/i)?.[1]?.trim();
    const detail = codeMatch || msgMatch ? `${codeMatch || ''}${codeMatch && msgMatch ? ': ' : ''}${msgMatch || ''}` : '';
    return jsonReply(
      { ok: false, error: `Archive upload failed (HTTP ${upstream.status}${detail ? ` - ${detail}` : ''}).` },
      upstream.status === 400 ? 400 : 502,
      corsHeaders
    );
  }

  return jsonReply(
    {
      ok: true,
      key: auth.key,
      filename: auth.filename,
    },
    200,
    corsHeaders
  );
}

async function handleDelete(request, url, env, corsHeaders) {
  const token = url.searchParams.get('t') || '';
  const auth = await verifyToken(token, 'x', env);
  if (!auth.ok) return jsonReply({ ok: false, error: auth.error }, auth.status, corsHeaders);

  const ia = getIaConfig(env);
  if (!ia.writeReady) {
    return jsonReply({ ok: false, error: 'Internet Archive credentials are not configured on Worker.' }, 503, corsHeaders);
  }

  const s3Url = `https://s3.us.archive.org/${encodeURIComponent(ia.bucket)}/${encodeKeyPath(auth.key)}`;
  const upstream = await fetch(s3Url, {
    method: 'DELETE',
    headers: {
      Authorization: `LOW ${ia.accessKey}:${ia.secretKey}`,
    },
  });

  if (!upstream.ok && upstream.status !== 404) {
    return jsonReply(
      { ok: false, error: `Archive delete failed (HTTP ${upstream.status}).` },
      502,
      corsHeaders
    );
  }

  return jsonReply({ ok: true, deleted: true, key: auth.key }, 200, corsHeaders);
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request, env);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (isRateLimited(clientIp)) {
      return jsonReply({ ok: false, error: 'Too many requests. Please slow down.' }, 429, corsHeaders);
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === '/' || path === '/health') {
      const ia = getIaConfig(env);
      const secretSet = Boolean(String(env.PROXY || env.PROXY_SECRET || '').trim());
      return jsonReply(
        {
          ok: true,
          service: 'skillswap-archive-proxy',
          configured: ia.writeReady && secretSet,
          bucketSet: ia.readReady,
          credentialsSet: ia.writeReady,
          secretSet,
          maxTtlSeconds: Math.max(300, Math.min(10800, Number(env.MAX_TTL_SECONDS) || DEFAULT_MAX_TTL_SECONDS)),
        },
        200,
        corsHeaders
      );
    }

    if (path === '/f' && (request.method === 'GET' || request.method === 'HEAD')) {
      return handleRead(request, url, env, corsHeaders);
    }

    if (path === '/u' && (request.method === 'PUT' || request.method === 'POST')) {
      return handleUpload(request, url, env, corsHeaders);
    }

    if (path === '/d' && (request.method === 'DELETE' || request.method === 'POST')) {
      return handleDelete(request, url, env, corsHeaders);
    }

    return jsonReply({ ok: false, error: 'Not found.' }, 404, corsHeaders);
  },
};
