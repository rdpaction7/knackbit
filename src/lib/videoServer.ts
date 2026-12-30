import type { VideoServerProvider, VideoServerSetting } from '@/src/types';

export function normalizeVideoServerProvider(raw: string | null | undefined): VideoServerProvider | null {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'b2' || clean === 'backblaze' || clean === 'tigris' || clean === 's3') {
    return 'b2';
  }
  if (
    clean === 'archive' ||
    clean === 'ia' ||
    clean === 'internetarchive' ||
    clean === 'internet-archive' ||
    clean === 'archive.org'
  ) {
    return 'archive';
  }
  return null;
}

export function normalizeHttpsBaseUrl(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(
      'Cloudflare Worker URL must be a valid https:// URL (e.g. https://skillswap-archive.your-name.workers.dev).'
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Cloudflare Worker URL must use https://.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`.slice(0, 500);
}

export function resolveVideoServerLabel(
  setting: Pick<VideoServerSetting, 'provider'> | null | undefined
): string {
  return setting?.provider === 'b2' ? 'Backblaze B2' : 'Internet Archive (CF Proxy)';
}
