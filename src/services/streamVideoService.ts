import { auth } from '@/src/lib/firebase';

export type StreamVideoMode = 'call' | 'livestream';

export interface StreamVideoSessionResponse {
  apiKey: string;
  appId: string;
  token: string;
  callType: 'default' | 'livestream';
  callId: string;
  expiresAt: number;
  user: {
    id: string;
    name: string;
    image?: string;
  };
}

export class StreamConfigError extends Error {
  appId?: string;
  missingCredentials: boolean;

  constructor(message: string, appId?: string, missingCredentials = false) {
    super(message);
    this.name = 'StreamConfigError';
    this.appId = appId;
    this.missingCredentials = missingCredentials;
  }
}

export function buildStreamCallId(mode: StreamVideoMode, conversationId: string): string {
  const safeConv = conversationId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40);
  const prefix = mode === 'livestream' ? 'ss-live' : 'ss-dm';
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}-${safeConv}-${suffix}`.slice(0, 64);
}

export function buildStreamInviteMessage(mode: StreamVideoMode, callId: string): string {
  if (mode === 'livestream') {
    return `[LIVESTREAM:${callId}] Started a live stream lesson — tap Watch Livestream to join.`;
  }
  return `[LIVE_CALL:${callId}] Started a live video call — tap Join Call to connect.`;
}

export function formatCallDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s < 10 ? '0' : ''}${s}s`;
}

export function buildStreamCallEndedMessage(
  mode: StreamVideoMode,
  callId: string,
  durationSeconds?: number
): string {
  const formattedDuration =
    typeof durationSeconds === 'number' && durationSeconds > 0
      ? formatCallDuration(durationSeconds)
      : '';
  const prefix = mode === 'livestream' ? '[LIVESTREAM_ENDED:' : '[CALL_ENDED:';
  const label =
    mode === 'livestream'
      ? formattedDuration
        ? `Livestream ended • ${formattedDuration}`
        : 'Livestream ended'
      : formattedDuration
        ? `Video call ended • ${formattedDuration}`
        : 'Video call ended';
  return `${prefix}${callId}] ${label}`;
}

export function parseStreamInviteMessage(
  text: string
): { mode: StreamVideoMode; callId: string; label: string } | null {
  if (!text) return null;
  const clean = text.trim();
  const liveMatch = clean.match(/^\[LIVESTREAM:([^\]]+)\]\s*([\s\S]*)$/);
  if (liveMatch) {
    return {
      mode: 'livestream',
      callId: liveMatch[1].trim(),
      label: liveMatch[2]?.trim() || 'Live stream lesson started.',
    };
  }
  const callMatch = clean.match(/^\[LIVE_CALL:([^\]]+)\]\s*([\s\S]*)$/);
  if (callMatch) {
    return {
      mode: 'call',
      callId: callMatch[1].trim(),
      label: callMatch[2]?.trim() || 'Live video call started.',
    };
  }
  return null;
}

export function parseStreamCallEndedMessage(
  text: string
): { mode: StreamVideoMode; callId: string; label: string } | null {
  if (!text) return null;
  const clean = text.trim();
  const liveMatch = clean.match(/^\[LIVESTREAM_ENDED:([^\]]+)\]\s*([\s\S]*)$/);
  if (liveMatch) {
    return {
      mode: 'livestream',
      callId: liveMatch[1].trim(),
      label: liveMatch[2]?.trim() || 'Livestream ended.',
    };
  }
  const callMatch = clean.match(/^\[CALL_ENDED:([^\]]+)\]\s*([\s\S]*)$/);
  if (callMatch) {
    return {
      mode: 'call',
      callId: callMatch[1].trim(),
      label: callMatch[2]?.trim() || 'Video call ended.',
    };
  }
  return null;
}


export async function requestStreamVideoSession(params: {
  mode: StreamVideoMode;
  callId: string;
  conversationId?: string;
  displayName?: string;
  avatarUrl?: string;
}): Promise<StreamVideoSessionResponse> {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in to start a video call.');
  }
  const idToken = await currentUser.getIdToken();

  const res = await fetch('/api/stream-video', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<StreamVideoSessionResponse> & {
    error?: string;
    missingCredentials?: boolean;
    appId?: string;
  };

  if (!res.ok) {
    if (res.status === 503 || data.missingCredentials) {
      throw new StreamConfigError(
        data.error ||
          'Stream Video credentials are not configured on this server yet.',
        data.appId,
        true
      );
    }
    throw new Error(data.error || 'Unable to connect to Stream Video.');
  }

  if (!data.apiKey || !data.token || !data.callId || !data.user?.id) {
    throw new Error('Invalid response from Stream Video token endpoint.');
  }

  return data as StreamVideoSessionResponse;
}
