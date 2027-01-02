import { StreamClient } from '@stream-io/node-sdk';
import {
  HttpError,
  handleOptions,
  jsonResponse,
  verifyCaller,
} from '../course-files/_lib.js';

const DEFAULT_STREAM_APP_ID = '1741853';
const TOKEN_TTL_SECONDS = 60 * 60; // 1 hour
const SAFE_CALL_ID_RE = /^[a-zA-Z0-9_-]{3,64}$/;

function resolveStreamConfig() {
  const appId = (process.env.STREAM_APP_ID || DEFAULT_STREAM_APP_ID).trim();
  const apiKey = (process.env.STREAM_API_KEY || '').trim();
  const apiSecret = (process.env.STREAM_API_SECRET || '').trim();
  return {
    appId,
    apiKey,
    apiSecret,
    configured: Boolean(apiKey && apiSecret),
  };
}

function sanitizeDisplayName(value: unknown, fallback: string): string {
  const clean = String(value || '').trim().slice(0, 80);
  return clean || fallback;
}

function sanitizeImageUrl(value: unknown): string | undefined {
  const raw = String(value || '').trim().slice(0, 500);
  if (/^https:\/\//i.test(raw)) return raw;
  return undefined;
}

export async function handleStreamVideoRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return handleOptions(req);
  }

  const config = resolveStreamConfig();

  if (req.method === 'GET') {
    return jsonResponse(req, {
      configured: config.configured,
      appId: config.appId,
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const caller = await verifyCaller(req);

    if (!config.configured) {
      return jsonResponse(
        req,
        {
          error: `Stream Video is not configured on this server yet. Add STREAM_API_KEY and STREAM_API_SECRET for Stream App ID ${config.appId} to your server environment variables and restart.`,
          missingCredentials: true,
          appId: config.appId,
        },
        503
      );
    }

    let body: {
      mode?: string;
      callId?: string;
      conversationId?: string;
      displayName?: string;
      avatarUrl?: string;
    } = {};
    try {
      body = (await req.json()) as typeof body;
    } catch {
      body = {};
    }

    const mode: 'call' | 'livestream' =
      body.mode === 'livestream' ? 'livestream' : 'call';
    const callType = mode === 'livestream' ? 'livestream' : 'default';

    const rawCallId = String(body.callId || '').trim();
    const rawConvId = String(body.conversationId || '').trim();
    const derivedCallId = rawCallId
      ? rawCallId
      : rawConvId
        ? `${mode === 'livestream' ? 'ss-live' : 'ss-dm'}-${rawConvId}`
        : `${mode === 'livestream' ? 'ss-live' : 'ss-dm'}-${caller.uid}`;
    const callId = derivedCallId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);

    if (!SAFE_CALL_ID_RE.test(callId)) {
      return jsonResponse(req, { error: 'Invalid call ID.' }, 400);
    }

    const displayName = sanitizeDisplayName(
      body.displayName,
      caller.email ? caller.email.split('@')[0] : 'SkillSwap Member'
    );
    const image = sanitizeImageUrl(body.avatarUrl);

    const streamClient = new StreamClient(config.apiKey, config.apiSecret);

    // Best-effort profile sync so Stream shows the participant's name, photo, and admin capabilities
    try {
      await streamClient.upsertUsers([
        {
          id: caller.uid,
          name: displayName,
          role: 'admin',
          ...(image ? { image } : {}),
        },
      ]);
    } catch (syncErr) {
      console.warn('Stream upsertUsers warning:', syncErr);
    }

    const quotaSettings = {
      screensharing: {
        enabled: true,
        access_request_enabled: false,
        target_resolution: { width: 1280, height: 720, bitrate: 600000 },
      },
      audio: {
        default_device: 'speaker' as const,
        access_request_enabled: false,
        mic_default_on: true,
        opus_dtx_enabled: true,
        redundant_coding_enabled: false,
        hifi_audio_enabled: false,
      },
      video: {
        enabled: true,
        access_request_enabled: false,
        camera_default_on: true,
        target_resolution: { width: 640, height: 360, bitrate: 400000 },
      },
    };

    const safeSettings = {
      screensharing: {
        enabled: true,
        access_request_enabled: false,
      },
      audio: {
        default_device: 'speaker' as const,
        access_request_enabled: false,
        mic_default_on: true,
        opus_dtx_enabled: true,
        redundant_coding_enabled: false,
        hifi_audio_enabled: false,
      },
      video: {
        enabled: true,
        access_request_enabled: false,
        camera_default_on: true,
      },
    };

    const call = streamClient.video.call(callType, callId);
    let created = false;
    try {
      const res = await call.getOrCreate({
        data: {
          created_by_id: caller.uid,
          members: [{ user_id: caller.uid, role: 'admin' }],
          settings_override: quotaSettings,
        },
      });
      created = Boolean(res.created);
    } catch (callErr) {
      console.warn('Stream call getOrCreate with quota settings failed, retrying safe settings:', callErr);
      try {
        const res = await call.getOrCreate({
          data: {
            created_by_id: caller.uid,
            members: [{ user_id: caller.uid, role: 'admin' }],
            settings_override: safeSettings,
          },
        });
        created = Boolean(res.created);
      } catch (retryErr) {
        console.warn('Stream call getOrCreate fallback warning:', retryErr);
      }
    }

    // Repair existing calls that may have had video/screensharing disabled by older overrides
    if (!created) {
      try {
        await call.update({ settings_override: quotaSettings });
      } catch (updateErr) {
        console.warn('Stream call.update with quota settings failed, retrying safe settings:', updateErr);
        try {
          await call.update({ settings_override: safeSettings });
        } catch (retryUpdateErr) {
          console.warn('Stream call.update fallback warning:', retryUpdateErr);
        }
      }
    }

    // Ensure both the host and any joining participant hold admin capability on the call
    try {
      await call.updateCallMembers({
        update_members: [{ user_id: caller.uid, role: 'admin' }],
      });
    } catch (memberErr) {
      console.warn('Stream updateCallMembers warning:', memberErr);
    }

    const token = streamClient.generateUserToken({
      user_id: caller.uid,
      role: 'admin',
      validity_in_seconds: TOKEN_TTL_SECONDS,
    });

    const expiresAt = Date.now() + TOKEN_TTL_SECONDS * 1000;

    return jsonResponse(req, {
      apiKey: config.apiKey,
      appId: config.appId,
      token,
      callType,
      callId,
      expiresAt,
      user: {
        id: caller.uid,
        name: displayName,
        ...(image ? { image } : {}),
      },
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse(req, { error: err.message }, err.status);
    }
    console.error('Stream video token error:', err);
    return jsonResponse(
      req,
      {
        error: err instanceof Error ? err.message : 'Unable to start Stream Video session.',
      },
      500
    );
  }
}
