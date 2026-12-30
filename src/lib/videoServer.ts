import type { VideoServerProvider, VideoServerSetting } from '@/src/types';

export const DEFAULT_TELEGRAM_CHANNEL_ID = '-1005962671852';

export function normalizeVideoServerProvider(raw: string | null | undefined): VideoServerProvider | null {
  const clean = (raw || '').trim().toLowerCase();
  if (clean === 'b2' || clean === 'backblaze' || clean === 'tigris' || clean === 's3') {
    return 'b2';
  }
  if (clean === 'telegram' || clean === 'tg' || clean === 'mtproto' || clean === 'hydrogram') {
    return 'telegram';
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
    throw new Error('Telegram stream URL must be a valid https:// URL (e.g. https://your-space.hf.space).');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Telegram stream URL must use https://.');
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`.slice(0, 500);
}

export function normalizeTelegramChannelId(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_TELEGRAM_CHANNEL_ID;
  if (!/^-?[0-9]{1,24}$/.test(trimmed)) {
    throw new Error('Telegram channel ID must be an integer (e.g. -1005962671852).');
  }
  return trimmed;
}

export function buildTelegramStreamUrl(baseUrl: string, messageId: number | string): string {
  const cleanBase = (baseUrl || '').trim().replace(/\/+$/, '');
  const id = String(messageId || '').trim();
  if (!cleanBase || !/^[1-9][0-9]*$/.test(id)) return '';
  return `${cleanBase}/stream/${id}`;
}

export function resolveVideoServerLabel(setting: Pick<VideoServerSetting, 'provider'> | null | undefined): string {
  return setting?.provider === 'telegram' ? 'Telegram MTProto' : 'Backblaze B2';
}
