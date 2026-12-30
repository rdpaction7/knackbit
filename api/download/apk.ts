const APK_SOURCE_URL =
  (process.env.APK_DOWNLOAD_URL || '').trim() ||
  'https://github.com/rdpaction7/Skillswpa/releases/download/V200/knackbit.apk';

function isValidApkSourceUrl(raw: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function checkUpstreamApkAvailability(): Promise<{ ok: boolean; contentLength: string | null }> {
  try {
    let upstream = await fetch(APK_SOURCE_URL, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'User-Agent': 'SkillSwap-App-Downloader' },
    });
    if (upstream.status === 405 || upstream.status === 501) {
      upstream = await fetch(APK_SOURCE_URL, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': 'SkillSwap-App-Downloader',
          Range: 'bytes=0-0',
        },
      });
    }
    if (!upstream.ok) {
      return { ok: false, contentLength: null };
    }
    return {
      ok: true,
      contentLength: upstream.headers.get('content-length'),
    };
  } catch {
    return { ok: false, contentLength: null };
  }
}

export async function HEAD(): Promise<Response> {
  if (!isValidApkSourceUrl(APK_SOURCE_URL)) {
    return new Response(null, { status: 503 });
  }
  const probe = await checkUpstreamApkAvailability();
  if (!probe.ok) {
    return new Response(null, { status: 502 });
  }
  const headers = new Headers({
    'Content-Type': 'application/vnd.android.package-archive',
    'Content-Disposition': 'attachment; filename="skillswap.apk"',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
  });
  if (probe.contentLength) {
    headers.set('Content-Length', probe.contentLength);
  }
  return new Response(null, { status: 200, headers });
}

export async function GET(): Promise<Response> {
  if (!isValidApkSourceUrl(APK_SOURCE_URL)) {
    return new Response('SkillSwap APK download URL is not configured.', { status: 503 });
  }
  try {
    const upstream = await fetch(APK_SOURCE_URL, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'SkillSwap-App-Downloader',
      },
    });
    if (!upstream.ok || !upstream.body) {
      return new Response('SkillSwap APK package is temporarily unavailable.', { status: 502 });
    }
    const headers = new Headers();
    headers.set('Content-Type', 'application/vnd.android.package-archive');
    headers.set('Content-Disposition', 'attachment; filename="skillswap.apk"');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    const len = upstream.headers.get('content-length');
    if (len) headers.set('Content-Length', len);
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return new Response('Unable to fetch SkillSwap APK.', { status: 502 });
  }
}
