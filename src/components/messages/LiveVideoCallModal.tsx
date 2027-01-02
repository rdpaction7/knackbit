import React, { useEffect, useRef, useState } from 'react';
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
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  ScreenShare,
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

function VideoCallStage({
  call,
  title,
  onEndCall,
}: {
  call: Call;
  title: string;
  onEndCall: () => void;
}) {
  const {
    useCallCallingState,
    useParticipantCount,
    useCameraState,
    useMicrophoneState,
    useScreenShareState,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const participantCount = useParticipantCount();

  const { camera, isMute: camMuted } = useCameraState();
  const { microphone, isMute: micMuted } = useMicrophoneState();
  const { screenShare, isMute: screenShareMuted } = useScreenShareState();
  const isScreenSharing = !screenShareMuted;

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

      <div className="min-h-0 flex-1 overflow-hidden px-2 pb-2 sm:px-4">
        <SpeakerLayout participantsBarPosition="bottom" />
      </div>

      {/* Control bar: ensures mic, camera, screen share, and clean call cutting */}
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-3 border-t border-white/10 bg-black/60 px-4 py-3 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => void microphone.toggle()}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all ${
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
          onClick={() => void camera.toggle()}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all ${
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
          onClick={() => void screenShare.toggle()}
          className={`inline-flex h-11 w-11 items-center justify-center rounded-full transition-all ${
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
  onEndCall,
  onLeaveViewer,
}: {
  call: Call;
  role: 'host' | 'viewer';
  title: string;
  onEndCall: () => void;
  onLeaveViewer: () => void;
}) {
  const {
    useCallCallingState,
    useIsCallLive,
    useParticipantCount,
    useCameraState,
    useMicrophoneState,
  } = useCallStateHooks();
  const callingState = useCallCallingState();
  const isLive = useIsCallLive();
  const participantCount = useParticipantCount();
  const { camera, isMute: camMuted } = useCameraState();
  const { microphone, isMute: micMuted } = useMicrophoneState();
  const [togglingLive, setTogglingLive] = useState(false);

  const handleToggleLive = async () => {
    setTogglingLive(true);
    try {
      if (isLive) {
        await call.stopLive();
      } else {
        await call.goLive();
      }
    } catch (err) {
      console.error('Failed to toggle livestream state:', err);
    } finally {
      setTogglingLive(false);
    }
  };

  if (callingState === CallingState.JOINING || callingState === CallingState.IDLE) {
    return (
      <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 text-white/85">
        <Loader2 className="h-7 w-7 animate-spin text-[#00D68F]" />
        <p className="text-sm font-medium">
          {role === 'host' ? 'Preparing livestream backstage...' : `Connecting to ${title}’s livestream...`}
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

      <div className="min-h-0 flex-1 overflow-hidden px-2 pb-2 sm:px-4">
        <LivestreamLayout showParticipantCount={false} showDuration={true} showLiveBadge={false} />
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-center gap-2.5 border-t border-white/10 bg-black/50 px-4 py-3">
        {role === 'host' && (
          <>
            <button
              type="button"
              onClick={() => void microphone.toggle()}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                micMuted ? 'bg-[#FF4D4F] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void camera.toggle()}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                camMuted ? 'bg-[#FF4D4F] text-white' : 'bg-white/15 text-white hover:bg-white/25'
              }`}
              aria-label={camMuted ? 'Turn camera on' : 'Turn camera off'}
              title={camMuted ? 'Turn camera on' : 'Turn camera off'}
            >
              {camMuted ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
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
  useBodyScrollLock(open, onClose);

  const [client, setClient] = useState<StreamVideoClient | null>(null);
  const [call, setCall] = useState<Call | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [missingCredsAppId, setMissingCredsAppId] = useState<string | null>(null);
  const [remoteEnded, setRemoteEnded] = useState(false);

  const activeClientRef = useRef<StreamVideoClient | null>(null);
  const activeCallRef = useRef<Call | null>(null);
  const callStartTimeRef = useRef<number | null>(null);
  const hasJoinedRef = useRef(false);
  const hasEndedRef = useRef(false);

  const performCleanCut = async () => {
    if (hasEndedRef.current) return;
    hasEndedRef.current = true;

    const currentCall = activeCallRef.current;
    const currentClient = activeClientRef.current;

    const durationSeconds = callStartTimeRef.current
      ? Math.max(1, Math.round((Date.now() - callStartTimeRef.current) / 1000))
      : undefined;

    // Always send the call ended message so the chat card transitions to Call Ended
    try {
      onEndCall?.({ durationSeconds, callId, mode });
    } catch (err) {
      console.warn('onEndCall callback error:', err);
    }

    if (currentCall) {
      try {
        // Immediately release media devices so browser camera / mic indicator turns off
        await currentCall.camera.disable().catch(() => {});
        await currentCall.microphone.disable().catch(() => {});
        await currentCall.screenShare.disable().catch(() => {});

        // Terminate call on Stream server so it cuts cleanly for both sides
        await currentCall.endCall().catch(async () => {
          await currentCall.leave().catch(() => {});
        });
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

    onClose();
  };

  // Auto-end call if participant count drops to 1 (the other participant left)
  useEffect(() => {
    if (!call || !hasJoinedRef.current) return;
    const unsubscribe = call.state.participants$.subscribe((participants) => {
      if (
        participants &&
        participants.length <= 1 &&
        hasJoinedRef.current &&
        !hasEndedRef.current &&
        (mode === 'call' || role === 'host')
      ) {
        // Give a 1-minute grace period (60 seconds) for the other participant to join or pick up
        const timer = setTimeout(() => {
          if (call.state.participants.length <= 1 && !hasEndedRef.current) {
            void performCleanCut();
          }
        }, 60000);
        return () => clearTimeout(timer);
      }
    });
    return () => {
      unsubscribe.unsubscribe();
    };
  }, [call, mode, role]);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setConnecting(true);
    setErrorMsg('');
    setMissingCredsAppId(null);
    setRemoteEnded(false);
    hasEndedRef.current = false;
    hasJoinedRef.current = false;
    callStartTimeRef.current = null;

    const teardown = async () => {
      const prevCall = activeCallRef.current;
      const prevClient = activeClientRef.current;
      activeCallRef.current = null;
      activeClientRef.current = null;
      setCall(null);
      setClient(null);

      if (!hasEndedRef.current) {
        hasEndedRef.current = true;
        const durationSeconds = callStartTimeRef.current
          ? Math.max(1, Math.round((Date.now() - callStartTimeRef.current) / 1000))
          : undefined;
        try {
          onEndCall?.({ durationSeconds, callId, mode });
        } catch {
          // ignore callback error
        }
      }

      if (prevCall) {
        try {
          await prevCall.camera.disable().catch(() => {});
          await prevCall.microphone.disable().catch(() => {});
          await prevCall.screenShare.disable().catch(() => {});
          await prevCall.endCall().catch(async () => {
            await prevCall.leave().catch(() => {});
          });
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
          displayName,
          avatarUrl,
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
              displayName,
              avatarUrl,
            });
            return refreshed.token;
          },
        });

        const videoCall = videoClient.call(session.callType, session.callId);

        // Listen for call ending event from the other party
        videoCall.on('call.ended', () => {
          setRemoteEnded(true);
          void videoCall.camera.disable().catch(() => {});
          void videoCall.microphone.disable().catch(() => {});
          void videoCall.screenShare.disable().catch(() => {});
          setTimeout(() => {
            onClose();
          }, 2400);
        });

        if (mode === 'livestream' && role === 'viewer') {
          await videoCall.join({ create: false });
        } else {
          await videoCall.join({ create: true });
          if (mode === 'call' || role === 'host') {
            await videoCall.camera.enable().catch(() => {});
            await videoCall.microphone.enable().catch(() => {});
          }
        }

        if (cancelled) {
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
  }, [open, mode, role, callId, conversationId, displayName, avatarUrl]);

  if (!open) return null;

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
                  : 'Live video call powered by Stream Video'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void performCleanCut()}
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
                    Stream App ID: <span className="font-mono-tabular text-[#00D68F]">{missingCredsAppId}</span>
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
                onClick={() => void performCleanCut()}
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
                      onEndCall={() => void performCleanCut()}
                      onLeaveViewer={onClose}
                    />
                  ) : (
                    <VideoCallStage
                      call={call}
                      title={title}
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
