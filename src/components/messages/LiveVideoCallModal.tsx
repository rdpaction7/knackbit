import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Call,
  CallingState,
  LivestreamLayout,
  SpeakerLayout,
  StreamCall,
  StreamTheme,
  StreamVideo,
  StreamVideoClient,
  useCallStateHooks,
} from '@stream-io/video-react-sdk';
import '@stream-io/video-react-sdk/dist/css/styles.css';
import {
  AlertCircle,
  FlipHorizontal2,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  ScreenShare,
  SwitchCamera,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import {
  StreamConfigError,
  requestStreamVideoSession,
  type StreamVideoMode,
} from '@/src/services/streamVideoService';

export interface LiveVideoCallModalProps {
  open: boolean;
  mode: StreamVideoMode;
  role: 'host' | 'viewer';
  callId: string;
  conversationId: string;
  title: string;
  displayName: string;
  avatarUrl?: string;
  onClose: () => void;
  onEndCall?: (info: {
    durationSeconds?: number;
    callId: string;
    mode: StreamVideoMode;
  }) => void;
}

function formatMediaError(kind: 'mic' | 'camera' | 'screenShare', err: unknown): string {
  const label =
    kind === 'mic' ? 'Microphone' : kind === 'camera' ? 'Camera' : 'Screen sharing';
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : '';

  if (kind === 'screenShare') {
    if (
      name === 'NotSupportedError' ||
      /getDisplayMedia/i.test(message) ||
      /not supported/i.test(message)
    ) {
      return 'Screen sharing is not supported in this mobile browser. Open the call on a desktop browser to share your screen.';
    }
    if (name === 'AbortError' || /cancelled|canceled/i.test(message)) {
      return '';
    }
  }

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission|not allowed|denied/i.test(message)
  ) {
    return `${label} permission was blocked. Allow it in your browser site settings and tap the button again.`;
  }

  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return `No ${kind === 'mic' ? 'microphone' : 'camera'} device was found on this device.`;
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return `${label} is already in use by another app or tab.`;
  }

  return message ? `${label} error: ${message}` : `Unable to toggle ${label.toLowerCase()}.`;
}

function MediaErrorBanner({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  if (!message) return null;
  return (
    <div className="mx-3 mt-2 flex items-start gap-2 rounded-xl border border-[#FF4D4F]/35 bg-[#FF4D4F]/15 px-3 py-2 text-xs text-[#FFD1D2] sm:mx-4">
      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF7A7C]" />
      <p className="min-w-0 flex-1 leading-relaxed">{message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss media alert"
        className="shrink-0 rounded p-0.5 text-white/70 hover:bg-white/10 hover:text-white"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

function VideoCallStage({
  title,
  initialMediaError,
  onEndCall,
}: {
  title: string;
  initialMediaError: string;
  onEndCall: () => void;
}) {
  const {
    useCallCallingState,
    useCallSettings,
    useParticipantCount,
    useCameraState,
    useMicrophoneState,
    useScreenShareState,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const callSettings = useCallSettings();
  const participantCount = useParticipantCount();

  const {
    microphone,
    optionsAwareIsMute: micMuted,
    isTogglePending: micPending,
  } = useMicrophoneState();
  const {
    camera,
    direction,
    optionsAwareIsMute: camMuted,
    isTogglePending: camPending,
  } = useCameraState();
  const {
    screenShare,
    optionsAwareIsMute: screenShareMuted,
    isTogglePending: screenPending,
  } = useScreenShareState();

  const isScreenSharing = !screenShareMuted;
  const [mediaError, setMediaError] = useState(initialMediaError);
  const [isMirrored, setIsMirrored] = useState(false);
  const [flippingCamera, setFlippingCamera] = useState(false);

  useEffect(() => {
    if (initialMediaError) {
      setMediaError(initialMediaError);
    }
  }, [initialMediaError]);

  const handleToggleMic = async () => {
    setMediaError('');
    try {
      await microphone.toggle();
    } catch (err) {
      const msg = formatMediaError('mic', err);
      if (msg) setMediaError(msg);
    }
  };

  const handleToggleCamera = async () => {
    setMediaError('');
    if (callSettings?.video?.enabled === false) {
      setMediaError('Video is disabled for this call session. Start a new call to enable your camera.');
      return;
    }
    try {
      await camera.toggle();
    } catch (err) {
      const msg = formatMediaError('camera', err);
      if (msg) setMediaError(msg);
    }
  };

  const handleToggleScreenShare = async () => {
    setMediaError('');
    if (callSettings?.screensharing?.enabled === false) {
      setMediaError('Screen sharing is disabled for this call session. Start a new call to share your screen.');
      return;
    }
    if (
      !isScreenSharing &&
      (typeof navigator === 'undefined' ||
        typeof navigator.mediaDevices?.getDisplayMedia !== 'function')
    ) {
      setMediaError(
        'Screen sharing is not supported in this mobile browser. Open the call on a desktop browser to share your screen.'
      );
      return;
    }
    try {
      await screenShare.toggle();
    } catch (err) {
      const msg = formatMediaError('screenShare', err);
      if (msg) setMediaError(msg);
    }
  };

  const handleFlipCamera = async () => {
    setMediaError('');
    setFlippingCamera(true);
    try {
      await camera.flip();
    } catch (err) {
      const msg = formatMediaError('camera', err);
      if (msg) setMediaError(msg);
    } finally {
      setFlippingCamera(false);
    }
  };

  if (callingState === CallingState.JOINING || callingState === CallingState.IDLE) {
    return (
      <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 text-white/85">
        <Loader2 className="h-7 w-7 animate-spin text-[#00D68F]" />
        <p className="text-sm font-medium">Joining video call with {title}...</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 text-xs text-white/75">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Users className="h-3.5 w-3.5 text-[#00D68F]" />
          <span className="font-mono-tabular">{participantCount}</span>
          <span>{participantCount === 1 ? 'participant' : 'participants'}</span>
        </span>
      </div>

      <MediaErrorBanner message={mediaError} onDismiss={() => setMediaError('')} />

      <div
        className={`min-h-0 flex-1 overflow-hidden px-2 pb-2 sm:px-4 ${
          !isMirrored ? '[&_.str-video__video--mirror:not(:picture-in-picture)]:transform-none!' : ''
        }`}
      >
        <SpeakerLayout participantsBarPosition="bottom" />
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-center gap-2.5 border-t border-white/10 bg-black/60 px-4 py-3 backdrop-blur-sm">
        <button
          type="button"
          disabled={micPending}
          onClick={() => void handleToggleMic()}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all disabled:opacity-60 ${
            micMuted
              ? 'bg-[#FF4D4F] text-white hover:bg-[#e14143]'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
        >
          {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <button
          type="button"
          disabled={camPending}
          onClick={() => void handleToggleCamera()}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all disabled:opacity-60 ${
            camMuted
              ? 'bg-[#FF4D4F] text-white hover:bg-[#e14143]'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          aria-label={camMuted ? 'Turn camera on' : 'Turn camera off'}
          title={camMuted ? 'Turn camera on' : 'Turn camera off'}
        >
          {camMuted ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
        </button>

        <button
          type="button"
          disabled={camMuted || camPending || flippingCamera}
          onClick={() => void handleFlipCamera()}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-all hover:bg-white/25 disabled:opacity-45"
          aria-label={`Flip camera (${direction === 'back' ? 'back' : 'front'})`}
          title={`Switch camera (${direction === 'back' ? 'back' : 'front'})`}
        >
          <SwitchCamera className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setIsMirrored((prev) => !prev)}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all ${
            isMirrored
              ? 'bg-[#00D68F] text-[#041B16] hover:bg-[#19E29E]'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          aria-label={isMirrored ? 'Disable mirror preview' : 'Mirror local preview'}
          title={isMirrored ? 'Preview mirrored (tap to unmirror)' : 'Preview unmirrored (tap to mirror)'}
        >
          <FlipHorizontal2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={screenPending}
          onClick={() => void handleToggleScreenShare()}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all disabled:opacity-60 ${
            isScreenSharing
              ? 'bg-[#00D68F] text-[#041B16] hover:bg-[#19E29E]'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
        >
          <ScreenShare className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onEndCall}
          className="inline-flex h-11 items-center gap-2 rounded-full bg-[#FF4D4F] px-5 text-xs font-semibold text-white shadow-lg shadow-[#FF4D4F]/20 transition-all hover:bg-[#e14143]"
          aria-label="End call"
          title="End call"
        >
          <PhoneOff className="h-4 w-4" />
          <span>End Call</span>
        </button>
      </div>
    </div>
  );
}

function LivestreamStage({
  call,
  role,
  title,
  initialMediaError,
  onEndCall,
  onLeaveViewer,
}: {
  call: Call;
  role: 'host' | 'viewer';
  title: string;
  initialMediaError: string;
  onEndCall: () => void;
  onLeaveViewer: () => void;
}) {
  const {
    useCallCallingState,
    useCallSettings,
    useIsCallLive,
    useParticipantCount,
    useCameraState,
    useMicrophoneState,
    useScreenShareState,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const callSettings = useCallSettings();
  const isLive = useIsCallLive();
  const participantCount = useParticipantCount();
  const {
    camera,
    direction,
    optionsAwareIsMute: camMuted,
    isTogglePending: camPending,
  } = useCameraState();
  const {
    microphone,
    optionsAwareIsMute: micMuted,
    isTogglePending: micPending,
  } = useMicrophoneState();
  const {
    screenShare,
    optionsAwareIsMute: screenShareMuted,
    isTogglePending: screenPending,
  } = useScreenShareState();
  const isScreenSharing = !screenShareMuted;
  const [togglingLive, setTogglingLive] = useState(false);
  const [mediaError, setMediaError] = useState(initialMediaError);
  const [isMirrored, setIsMirrored] = useState(false);
  const [flippingCamera, setFlippingCamera] = useState(false);

  useEffect(() => {
    if (initialMediaError) {
      setMediaError(initialMediaError);
    }
  }, [initialMediaError]);

  const handleToggleMic = async () => {
    setMediaError('');
    try {
      await microphone.toggle();
    } catch (err) {
      const msg = formatMediaError('mic', err);
      if (msg) setMediaError(msg);
    }
  };

  const handleToggleCamera = async () => {
    setMediaError('');
    if (callSettings?.video?.enabled === false) {
      setMediaError('Video is disabled for this livestream. Start a new session to enable your camera.');
      return;
    }
    try {
      await camera.toggle();
    } catch (err) {
      const msg = formatMediaError('camera', err);
      if (msg) setMediaError(msg);
    }
  };

  const handleToggleScreenShare = async () => {
    setMediaError('');
    if (callSettings?.screensharing?.enabled === false) {
      setMediaError('Screen sharing is disabled for this livestream. Start a new session to share your screen.');
      return;
    }
    if (
      !isScreenSharing &&
      (typeof navigator === 'undefined' ||
        typeof navigator.mediaDevices?.getDisplayMedia !== 'function')
    ) {
      setMediaError(
        'Screen sharing is not supported in this mobile browser. Open the studio on a desktop browser to share your screen.'
      );
      return;
    }
    try {
      await screenShare.toggle();
    } catch (err) {
      const msg = formatMediaError('screenShare', err);
      if (msg) setMediaError(msg);
    }
  };

  const handleFlipCamera = async () => {
    setMediaError('');
    setFlippingCamera(true);
    try {
      await camera.flip();
    } catch (err) {
      const msg = formatMediaError('camera', err);
      if (msg) setMediaError(msg);
    } finally {
      setFlippingCamera(false);
    }
  };

  const handleToggleLive = async () => {
    setTogglingLive(true);
    setMediaError('');
    try {
      if (isLive) {
        await call.stopLive();
      } else {
        await call.goLive();
      }
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : 'Failed to update livestream status.'
      );
    } finally {
      setTogglingLive(false);
    }
  };

  if (callingState === CallingState.JOINING || callingState === CallingState.IDLE) {
    return (
      <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 text-white/85">
        <Loader2 className="h-7 w-7 animate-spin text-[#00D68F]" />
        <p className="text-sm font-medium">
          {role === 'host'
            ? 'Preparing livestream backstage...'
            : `Connecting to ${title}’s livestream...`}
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-white/80">
        <div className="flex items-center gap-2.5">
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FF4D4F] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
              Live
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/85">
              Backstage
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-white/75">
            <Users className="h-3.5 w-3.5" />
            <span className="font-mono-tabular">{participantCount}</span>
            <span>watching</span>
          </span>
        </div>

        {role === 'viewer' && !isLive && (
          <span className="text-[11px] text-white/65">Waiting for host to go live...</span>
        )}
      </div>

      <MediaErrorBanner message={mediaError} onDismiss={() => setMediaError('')} />

      <div
        className={`min-h-0 flex-1 overflow-hidden px-2 pb-2 sm:px-4 ${
          !isMirrored ? '[&_.str-video__video--mirror:not(:picture-in-picture)]:transform-none!' : ''
        }`}
      >
        <LivestreamLayout showParticipantCount={false} showDuration={true} showLiveBadge={false} />
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-center gap-2.5 border-t border-white/10 bg-black/50 px-4 py-3">
        {role === 'host' && (
          <>
            <button
              type="button"
              disabled={micPending}
              onClick={() => void handleToggleMic()}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors disabled:opacity-60 ${
                micMuted ? 'bg-[#FF4D4F] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={camPending}
              onClick={() => void handleToggleCamera()}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors disabled:opacity-60 ${
                camMuted ? 'bg-[#FF4D4F] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={camMuted ? 'Turn camera on' : 'Turn camera off'}
              title={camMuted ? 'Turn camera on' : 'Turn camera off'}
            >
              {camMuted ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={camMuted || camPending || flippingCamera}
              onClick={() => void handleFlipCamera()}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 disabled:opacity-45"
              aria-label={`Flip camera (${direction === 'back' ? 'back' : 'front'})`}
              title={`Switch camera (${direction === 'back' ? 'back' : 'front'})`}
            >
              <SwitchCamera className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsMirrored((prev) => !prev)}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                isMirrored
                  ? 'bg-[#00D68F] text-[#041B16] hover:bg-[#19E29E]'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={isMirrored ? 'Disable mirror preview' : 'Mirror local preview'}
              title={isMirrored ? 'Preview mirrored (tap to unmirror)' : 'Preview unmirrored (tap to mirror)'}
            >
              <FlipHorizontal2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={screenPending}
              onClick={() => void handleToggleScreenShare()}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors disabled:opacity-60 ${
                isScreenSharing
                  ? 'bg-[#00D68F] text-[#041B16] hover:bg-[#19E29E]'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
              title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
            >
              <ScreenShare className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={togglingLive}
              onClick={() => void handleToggleLive()}
              className={`inline-flex h-10 items-center gap-1.5 rounded-full px-5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                isLive
                  ? 'bg-[#FF4D4F] text-white hover:bg-[#e14143]'
                  : 'bg-[#00D68F] text-[#041B16] hover:bg-[#19E29E]'
              }`}
            >
              <Radio className="h-3.5 w-3.5" />
              {togglingLive ? 'Updating...' : isLive ? 'End live broadcast' : 'Go live'}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={role === 'host' ? onEndCall : onLeaveViewer}
          className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/15 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/25"
        >
          <PhoneOff className="h-3.5 w-3.5" />
          {role === 'host' ? 'End studio session' : 'Leave stream'}
        </button>
      </div>
    </div>
  );
}

export function LiveVideoCallModal({
  open,
  mode,
  role,
  callId,
  conversationId,
  title,
  displayName,
  avatarUrl,
  onClose,
  onEndCall,
}: LiveVideoCallModalProps) {
  const [client, setClient] = useState<StreamVideoClient | null>(null);
  const [call, setCall] = useState<Call | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [initialMediaError, setInitialMediaError] = useState('');
  const [missingCredsAppId, setMissingCredsAppId] = useState<string | null>(null);
  const [remoteEnded, setRemoteEnded] = useState(false);

  const activeClientRef = useRef<StreamVideoClient | null>(null);
  const activeCallRef = useRef<Call | null>(null);
  const callStartTimeRef = useRef<number | null>(null);
  const hasJoinedRef = useRef(false);
  const hasEndedRef = useRef(false);
  const remoteEndedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onCloseRef = useRef(onClose);
  const onEndCallRef = useRef(onEndCall);
  const displayNameRef = useRef(displayName);
  const avatarUrlRef = useRef(avatarUrl);

  onCloseRef.current = onClose;
  onEndCallRef.current = onEndCall;
  displayNameRef.current = displayName;
  avatarUrlRef.current = avatarUrl;

  const isHostOrCall = mode === 'call' || role === 'host';

  const performCleanCut = useCallback(async () => {
    if (hasEndedRef.current) return;
    hasEndedRef.current = true;

    if (remoteEndedTimerRef.current) {
      clearTimeout(remoteEndedTimerRef.current);
      remoteEndedTimerRef.current = null;
    }

    const currentCall = activeCallRef.current;
    const currentClient = activeClientRef.current;
    activeCallRef.current = null;
    activeClientRef.current = null;

    const durationSeconds = callStartTimeRef.current
      ? Math.max(1, Math.round((Date.now() - callStartTimeRef.current) / 1000))
      : undefined;

    if (hasJoinedRef.current && isHostOrCall) {
      try {
        onEndCallRef.current?.({ durationSeconds, callId, mode });
      } catch (err) {
        console.warn('onEndCall callback error:', err);
      }
    }

    if (currentCall) {
      try {
        await currentCall.camera.disable().catch(() => {});
        await currentCall.microphone.disable().catch(() => {});
        await currentCall.screenShare.disable().catch(() => {});

        if (isHostOrCall) {
          await currentCall.endCall().catch(async () => {
            await currentCall.leave().catch(() => {});
          });
        } else {
          await currentCall.leave().catch(() => {});
        }
      } catch (err) {
        console.warn('Call termination error:', err);
      }
    }

    if (currentClient) {
      try {
        await currentClient.disconnectUser().catch(() => {});
      } catch {
        // ignore disconnect errors
      }
    }

    onCloseRef.current();
  }, [callId, isHostOrCall, mode]);

  const performCleanCutRef = useRef(performCleanCut);
  performCleanCutRef.current = performCleanCut;

  useBodyScrollLock(open, () => {
    if (isHostOrCall && hasJoinedRef.current) {
      void performCleanCutRef.current();
    } else {
      onCloseRef.current();
    }
  });

  // Auto-end call after a full 1-minute grace period if only 1 participant remains
  useEffect(() => {
    if (!call || !isHostOrCall) return;

    let aloneTimer: ReturnType<typeof setTimeout> | null = null;

    const clearAloneTimer = () => {
      if (aloneTimer) {
        clearTimeout(aloneTimer);
        aloneTimer = null;
      }
    };

    const subscription = call.state.participants$.subscribe((participants) => {
      if (!hasJoinedRef.current || hasEndedRef.current) {
        clearAloneTimer();
        return;
      }

      if (participants.length >= 2) {
        clearAloneTimer();
        return;
      }

      if (!aloneTimer) {
        aloneTimer = setTimeout(() => {
          aloneTimer = null;
          if (
            hasJoinedRef.current &&
            !hasEndedRef.current &&
            call.state.participants.length <= 1
          ) {
            void performCleanCutRef.current();
          }
        }, 60_000);
      }
    });

    return () => {
      clearAloneTimer();
      subscription.unsubscribe();
    };
  }, [call, isHostOrCall]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setConnecting(true);
    setErrorMsg('');
    setInitialMediaError('');
    setMissingCredsAppId(null);
    setRemoteEnded(false);
    hasEndedRef.current = false;
    hasJoinedRef.current = false;
    callStartTimeRef.current = null;

    const teardown = async () => {
      if (remoteEndedTimerRef.current) {
        clearTimeout(remoteEndedTimerRef.current);
        remoteEndedTimerRef.current = null;
      }

      const prevCall = activeCallRef.current;
      const prevClient = activeClientRef.current;
      activeCallRef.current = null;
      activeClientRef.current = null;
      setCall(null);
      setClient(null);

      // Only release local media tracks & leave on effect cleanup;
      // explicit endCall() / onEndCall() is reserved for user cut actions or the 1-min timer.
      if (prevCall) {
        try {
          await prevCall.camera.disable().catch(() => {});
          await prevCall.microphone.disable().catch(() => {});
          await prevCall.screenShare.disable().catch(() => {});
          await prevCall.leave().catch(() => {});
        } catch {
          // ignore cleanup errors
        }
      }
      if (prevClient) {
        try {
          await prevClient.disconnectUser().catch(() => {});
        } catch {
          // ignore cleanup errors
        }
      }
    };

    void (async () => {
      try {
        const session = await requestStreamVideoSession({
          mode,
          callId,
          conversationId,
          displayName: displayNameRef.current,
          avatarUrl: avatarUrlRef.current,
        });

        if (cancelled) return;

        const videoClient = new StreamVideoClient({
          apiKey: session.apiKey,
          user: {
            id: session.user.id,
            name: session.user.name,
            ...(session.user.image ? { image: session.user.image } : {}),
          },
          token: session.token,
          tokenProvider: async () => {
            const refreshed = await requestStreamVideoSession({
              mode,
              callId: session.callId,
              conversationId,
              displayName: displayNameRef.current,
              avatarUrl: avatarUrlRef.current,
            });
            return refreshed.token;
          },
        });

        const videoCall = videoClient.call(session.callType, session.callId);

        videoCall.on('call.ended', () => {
          if (cancelled || hasEndedRef.current) return;
          hasEndedRef.current = true;
          setRemoteEnded(true);
          void videoCall.camera.disable().catch(() => {});
          void videoCall.microphone.disable().catch(() => {});
          void videoCall.screenShare.disable().catch(() => {});
          remoteEndedTimerRef.current = setTimeout(() => {
            onCloseRef.current();
          }, 2400);
        });

        if (mode === 'livestream' && role === 'viewer') {
          await videoCall.join({ create: false });
        } else {
          await videoCall.join({ create: true });

          const startupErrors: string[] = [];
          try {
            await videoCall.camera.enable();
          } catch (camErr) {
            const msg = formatMediaError('camera', camErr);
            if (msg) startupErrors.push(msg);
          }
          try {
            await videoCall.microphone.enable();
          } catch (micErr) {
            const msg = formatMediaError('mic', micErr);
            if (msg) startupErrors.push(msg);
          }
          if (!cancelled && startupErrors.length > 0) {
            setInitialMediaError(startupErrors[0]);
          }
        }

        if (cancelled) {
          await videoCall.camera.disable().catch(() => {});
          await videoCall.microphone.disable().catch(() => {});
          await videoCall.screenShare.disable().catch(() => {});
          await videoCall.leave().catch(() => {});
          await videoClient.disconnectUser().catch(() => {});
          return;
        }

        callStartTimeRef.current = Date.now();
        hasJoinedRef.current = true;
        activeClientRef.current = videoClient;
        activeCallRef.current = videoCall;
        setClient(videoClient);
        setCall(videoCall);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof StreamConfigError && err.missingCredentials) {
          setMissingCredsAppId(err.appId || '1741853');
        }
        setErrorMsg(
          err instanceof Error ? err.message : 'Unable to start Stream Video session.'
        );
      } finally {
        if (!cancelled) setConnecting(false);
      }
    })();

    return () => {
      cancelled = true;
      void teardown();
    };
  }, [open, mode, role, callId, conversationId]);

  if (!open) return null;

  const handleHeaderClose = () => {
    if (isHostOrCall && hasJoinedRef.current && !errorMsg && !remoteEnded) {
      void performCleanCut();
    } else {
      onCloseRef.current();
    }
  };

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'livestream' ? 'Livestream lesson' : 'Live video call'}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-0 backdrop-blur-sm sm:p-4"
    >
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#111315] text-white sm:h-[88vh] sm:max-w-5xl sm:rounded-2xl sm:border sm:border-white/10">
        {/* Top bar */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#00D68F]">
              {mode === 'livestream' ? <Radio className="h-4 w-4" /> : <Video className="h-4 w-4" />}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-white">
                {mode === 'livestream'
                  ? role === 'host'
                    ? `Livestream Studio · ${title}`
                    : `Watching ${title}`
                  : `Video Call · ${title}`}
              </h2>
              <p className="truncate text-[11px] text-white/60">
                {mode === 'livestream'
                  ? 'Low-latency live broadcast powered by Stream Video'
                  : 'SD live video call powered by Stream Video'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleHeaderClose}
            aria-label="Close video session"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/20 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {remoteEnded ? (
            <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 text-red-500">
                <PhoneOff className="h-7 w-7" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">Call Ended</h3>
              <p className="mt-1.5 text-xs text-white/70">
                The call has ended. Returning to conversation...
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-6 inline-flex h-9 items-center rounded-full bg-white/15 px-5 text-xs font-semibold text-white hover:bg-white/25"
              >
                Close
              </button>
            </div>
          ) : errorMsg ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FF4D4F]/15 text-[#FF7A7C]">
                <AlertCircle className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">
                {missingCredsAppId ? 'Stream API credentials needed' : 'Could not connect to call'}
              </h3>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-white/70">
                {errorMsg}
              </p>
              {missingCredsAppId && (
                <div className="mt-4 w-full max-w-md rounded-xl border border-white/10 bg-white/5 p-3.5 text-left text-[11px] leading-relaxed text-white/75">
                  <p className="font-semibold text-white">
                    Stream App ID:{' '}
                    <span className="font-mono-tabular text-[#00D68F]">{missingCredsAppId}</span>
                  </p>
                  <p className="mt-1.5">
                    Add these two variables from your Stream Dashboard to your server environment and restart:
                  </p>
                  <p className="font-mono-tabular mt-1.5 text-white/90">
                    STREAM_API_KEY=&lt;your key&gt;
                    <br />
                    STREAM_API_SECRET=&lt;your secret&gt;
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={onClose}
                className="mt-6 rounded-full bg-white/15 px-5 py-2 text-xs font-semibold text-white hover:bg-white/25"
              >
                Close
              </button>
            </div>
          ) : connecting || !client || !call ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-white/85">
              <Loader2 className="h-7 w-7 animate-spin text-[#00D68F]" />
              <p className="text-sm font-medium">
                {mode === 'livestream'
                  ? 'Connecting to Stream livestream...'
                  : 'Connecting to Stream video call...'}
              </p>
            </div>
          ) : (
            <StreamVideo client={client}>
              <StreamCall call={call}>
                <StreamTheme className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
                  {mode === 'livestream' ? (
                    <LivestreamStage
                      call={call}
                      role={role}
                      title={title}
                      initialMediaError={initialMediaError}
                      onEndCall={() => void performCleanCut()}
                      onLeaveViewer={() => void performCleanCut()}
                    />
                  ) : (
                    <VideoCallStage
                      title={title}
                      initialMediaError={initialMediaError}
                      onEndCall={() => void performCleanCut()}
                    />
                  )}
                </StreamTheme>
              </StreamCall>
            </StreamVideo>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
