import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  Settings,
  Settings2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuthorizedPrivateMediaUrl } from '@/src/services/courseFilesService';

export interface ProtectedVideoPlayerProps {
  src: string;
  altSrc?: string;
  poster?: string;
  title?: string;
  viewerLabel?: string;
  compact?: boolean;
}

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

type QualityOptionId = 'auto' | '1080p' | '720p' | '480p' | '360p';

type SettingsView = 'closed' | 'root' | 'quality' | 'speed';

interface OrientationLockApi {
  lock?: (orientation: 'landscape' | 'portrait' | 'any' | 'natural') => Promise<void>;
  unlock?: () => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function classifyResolutionShort(height: number): string {
  if (!height) return 'HD';
  if (height >= 2160) return '4K';
  if (height >= 1440) return '1440p';
  if (height >= 1080) return '1080p';
  if (height >= 720) return '720p';
  if (height >= 480) return '480p';
  return '360p';
}

function SkipBack10Icon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12.5 5C8.36 5 5 8.36 5 12.5C5 16.64 8.36 20 12.5 20C16.64 20 20 16.64 20 12.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M10.5 2.75L13.2 5L10.5 7.25"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="12.5"
        y="15.2"
        textAnchor="middle"
        fill="currentColor"
        fontSize="7.4"
        fontWeight="700"
        fontFamily="ui-monospace, monospace"
      >
        10
      </text>
    </svg>
  );
}

function SkipForward10Icon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M11.5 5C15.64 5 19 8.36 19 12.5C19 16.64 15.64 20 11.5 20C7.36 20 4 16.64 4 12.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M13.5 2.75L10.8 5L13.5 7.25"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="11.5"
        y="15.2"
        textAnchor="middle"
        fill="currentColor"
        fontSize="7.4"
        fontWeight="700"
        fontFamily="ui-monospace, monospace"
      >
        10
      </text>
    </svg>
  );
}

export function ProtectedVideoPlayer({
  src,
  altSrc,
  poster,
  title,
  compact = false,
}: ProtectedVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const pendingRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);

  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [qualityId, setQualityId] = useState<QualityOptionId>('auto');
  const [nativeHeight, setNativeHeight] = useState<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isTheaterExpanded, setIsTheaterExpanded] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsView, setSettingsView] = useState<SettingsView>('closed');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubPreviewTime, setScrubPreviewTime] = useState<number | null>(null);
  const scrubberTrackRef = useRef<HTMLDivElement>(null);
  const isScrubbingRef = useRef(false);
  const scrubPreviewRef = useRef<number | null>(null);
  const lastSeekCommitRef = useRef(0);

  const useAlt = Boolean((altSrc || '').trim()) && (qualityId === '480p' || qualityId === '360p');
  const rawActiveSourceUrl = useAlt ? (altSrc || '').trim() : (src || '').trim();

  const primaryAuth = useAuthorizedPrivateMediaUrl((src || '').trim(), {
    enabled: !useAlt && Boolean((src || '').trim()),
  });
  const altAuth = useAuthorizedPrivateMediaUrl((altSrc || '').trim(), {
    enabled: useAlt && Boolean((altSrc || '').trim()),
  });

  const activeAuth = useAlt ? altAuth : primaryAuth;
  const activeSourceUrl = activeAuth.resolvedUrl;

  const qualityChoices = useMemo(() => {
    const detectedShort = nativeHeight > 0 ? classifyResolutionShort(nativeHeight) : 'HD';
    const hasAlt = Boolean((altSrc || '').trim());
    return [
      { id: 'auto' as const, label: 'Auto', hint: detectedShort },
      { id: '1080p' as const, label: '1080p', hint: nativeHeight >= 1080 ? 'Full HD' : 'High' },
      { id: '720p' as const, label: '720p', hint: 'HD' },
      { id: '480p' as const, label: '480p', hint: hasAlt ? 'Data Saver' : 'SD' },
      { id: '360p' as const, label: '360p', hint: hasAlt ? 'Compact' : 'Low' },
    ];
  }, [nativeHeight, altSrc]);

  const activeResolutionBadge = useMemo(() => {
    if (qualityId !== 'auto') return qualityId;
    return nativeHeight > 0 ? classifyResolutionShort(nativeHeight) : 'HD';
  }, [qualityId, nativeHeight]);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    if (!isPlaying || settingsView !== 'closed' || isScrubbing || isScrubbingRef.current) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, 3000);
  }, [clearHideTimer, isPlaying, settingsView, isScrubbing]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHideControls();
  }, [scheduleHideControls]);

  useEffect(() => {
    scheduleHideControls();
    return () => clearHideTimer();
  }, [isPlaying, settingsView, isScrubbing, scheduleHideControls, clearHideTimer]);

  // Reset player state when source changes (switching lesson)
  useEffect(() => {
    setHasStarted(false);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setNativeHeight(0);
    setMediaError(null);
    setSettingsView('closed');
    setControlsVisible(true);
    setIsScrubbing(false);
    setScrubPreviewTime(null);
    isScrubbingRef.current = false;
    scrubPreviewRef.current = null;
    pendingRestoreRef.current = null;
  }, [src]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = playbackSpeed;
  }, [playbackSpeed, activeSourceUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = isMuted ? 0 : volume;
    el.muted = isMuted;
  }, [volume, isMuted]);

  const unlockOrientationSafely = useCallback(() => {
    try {
      const orientation = screen.orientation as unknown as OrientationLockApi | undefined;
      orientation?.unlock?.();
    } catch {
      // Orientation unlock unsupported on desktop / restricted webviews
    }
  }, []);

  const lockLandscapeSafely = useCallback(async () => {
    try {
      const orientation = screen.orientation as unknown as OrientationLockApi | undefined;
      if (orientation?.lock) {
        await orientation.lock('landscape');
      }
    } catch {
      // Handled silently if orientation locking is not supported or not allowed
    }
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      const activeFs = document.fullscreenElement === containerRef.current;
      setIsFullscreen(activeFs);
      if (!activeFs) {
        unlockOrientationSafely();
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      unlockOrientationSafely();
    };
  }, [unlockOrientationSafely]);

  // Auto-enter fullscreen on coarse-pointer mobile if device physically rotates to landscape while playing
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;
    if (!isTouchDevice) return;

    const landscapeQuery = window.matchMedia('(orientation: landscape)');
    const handleOrientationShift = () => {
      if (landscapeQuery.matches) {
        if (isPlaying && containerRef.current && document.fullscreenElement !== containerRef.current) {
          containerRef.current.requestFullscreen?.().catch(() => {});
        }
      }
    };
    landscapeQuery.addEventListener('change', handleOrientationShift);
    return () => landscapeQuery.removeEventListener('change', handleOrientationShift);
  }, [isPlaying]);

  const togglePlay = useCallback(async () => {
    const el = videoRef.current;
    if (!el) return;
    setHasStarted(true);
    setSettingsView('closed');
    revealControls();
    if (el.paused || el.ended) {
      try {
        await el.play();
      } catch {
        setMediaError('Unable to start playback for this video stream.');
      }
    } else {
      el.pause();
    }
  }, [revealControls]);

  const resolveMediaDuration = useCallback((el: HTMLVideoElement): number => {
    if (Number.isFinite(el.duration) && el.duration > 0) return el.duration;
    if (el.seekable && el.seekable.length > 0) {
      const end = el.seekable.end(el.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) return end;
    }
    return 0;
  }, []);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const el = videoRef.current;
      if (!el) return;
      const maxDur = resolveMediaDuration(el) || duration;
      if (!maxDur) return;
      const next = Math.max(0, Math.min(maxDur, el.currentTime + deltaSeconds));
      el.currentTime = next;
      setCurrentTime(next);
      revealControls();
    },
    [duration, resolveMediaDuration, revealControls]
  );

  const computeTimeFromPointer = useCallback(
    (clientX: number): number | null => {
      const track = scrubberTrackRef.current;
      const el = videoRef.current;
      const maxDur = el ? resolveMediaDuration(el) || duration : duration;
      if (!track || !maxDur) return null;
      const rect = track.getBoundingClientRect();
      const ratio = (clientX - rect.left) / Math.max(1, rect.width);
      const clamped = Math.max(0, Math.min(1, ratio));
      return clamped * maxDur;
    },
    [duration, resolveMediaDuration]
  );

  const handleScrubPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const targetTime = computeTimeFromPointer(e.clientX);
    if (targetTime === null) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events without capture
    }
    isScrubbingRef.current = true;
    scrubPreviewRef.current = targetTime;
    setIsScrubbing(true);
    setScrubPreviewTime(targetTime);
    clearHideTimer();
    setControlsVisible(true);
  };

  const handleScrubPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRef.current) return;
    e.stopPropagation();
    const targetTime = computeTimeFromPointer(e.clientX);
    if (targetTime === null) return;
    scrubPreviewRef.current = targetTime;
    setScrubPreviewTime(targetTime);

    const el = videoRef.current;
    const now = performance.now();
    if (el && !el.seeking && el.readyState >= 2 && now - lastSeekCommitRef.current > 160) {
      el.currentTime = targetTime;
      lastSeekCommitRef.current = now;
    }
  };

  const finishScrub = (clientX?: number, pointerId?: number, elTarget?: HTMLDivElement | null) => {
    if (!isScrubbingRef.current) return;
    if (elTarget && pointerId !== undefined) {
      try {
        if (elTarget.hasPointerCapture?.(pointerId)) {
          elTarget.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }
    const resolved =
      clientX !== undefined
        ? computeTimeFromPointer(clientX) ?? scrubPreviewRef.current
        : scrubPreviewRef.current;
    isScrubbingRef.current = false;
    scrubPreviewRef.current = null;
    setIsScrubbing(false);
    setScrubPreviewTime(null);

    if (resolved !== null && videoRef.current) {
      videoRef.current.currentTime = resolved;
      setCurrentTime(resolved);
    }
    revealControls();
  };

  const handleSelectQuality = (nextQuality: QualityOptionId) => {
    const el = videoRef.current;
    const prevSource = rawActiveSourceUrl;
    const cleanAlt = (altSrc || '').trim();
    const nextSource =
      cleanAlt && (nextQuality === '480p' || nextQuality === '360p')
        ? cleanAlt
        : (src || '').trim();

    if (el && nextSource !== prevSource) {
      pendingRestoreRef.current = {
        time: el.currentTime || 0,
        shouldPlay: !el.paused && !el.ended,
      };
    }
    setQualityId(nextQuality);
    setSettingsView('closed');
    revealControls();
  };

  const handleToggleFullscreen = async () => {
    const container = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    if (!container) return;
    revealControls();

    try {
      if (document.fullscreenElement === container) {
        await document.exitFullscreen();
        setIsTheaterExpanded(false);
        unlockOrientationSafely();
        return;
      }

      if (isTheaterExpanded) {
        setIsTheaterExpanded(false);
        unlockOrientationSafely();
        return;
      }

      if (container.requestFullscreen) {
        await container.requestFullscreen();
        await lockLandscapeSafely();
      } else if (container.webkitRequestFullscreen) {
        await container.webkitRequestFullscreen();
        await lockLandscapeSafely();
      } else {
        setIsTheaterExpanded(true);
        await lockLandscapeSafely();
      }
    } catch {
      setIsTheaterExpanded(true);
      await lockLandscapeSafely();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === ' ' || e.key.toLowerCase() === 'k') {
      e.preventDefault();
      void togglePlay();
    } else if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'j') {
      e.preventDefault();
      seekBy(-10);
    } else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'l') {
      e.preventDefault();
      seekBy(10);
    } else if (e.key.toLowerCase() === 'm') {
      e.preventDefault();
      setIsMuted((prev) => !prev);
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      void handleToggleFullscreen();
    } else if (e.key === 'Escape') {
      setSettingsView('closed');
      if (isTheaterExpanded) {
        setIsTheaterExpanded(false);
        unlockOrientationSafely();
      }
    }
  };

  const blockContextAndDrag = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleSurfaceClick = () => {
    if (!hasStarted) {
      void togglePlay();
      return;
    }
    if (settingsView !== 'closed') {
      setSettingsView('closed');
      return;
    }
    if (!controlsVisible) {
      revealControls();
      return;
    }
    void togglePlay();
  };

  const wrapperClasses = isTheaterExpanded
    ? 'video-theater-active fixed inset-0 z-[90] flex items-center justify-center overflow-hidden bg-black no-media-save'
    : 'relative w-full overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-black shadow-sm no-media-save';

  const stageSizeClasses =
    isFullscreen || isTheaterExpanded
      ? 'h-full w-full flex-1 bg-black'
      : compact
      ? 'aspect-video max-h-60 w-full bg-black'
      : 'aspect-video w-full bg-black';

  const hudShowing = hasStarted && (controlsVisible || !isPlaying || settingsView !== 'closed');

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={hasStarted ? revealControls : undefined}
      onTouchStart={hasStarted ? revealControls : undefined}
      onContextMenu={blockContextAndDrag}
      onDragStart={blockContextAndDrag}
      aria-label={title ? `Video player: ${title}` : 'Course lesson video player'}
      className={`${wrapperClasses} focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00D68F]`}
    >
      <div className={`relative ${stageSizeClasses}`}>
        {/* Native browser controls strictly omitted + anti-download protections */}
        <video
          ref={videoRef}
          src={activeSourceUrl || undefined}
          poster={poster}
          playsInline
          preload="metadata"
          controlsList="nodownload noplaybackrate noremoteplayback"
          disablePictureInPicture
          disableRemotePlayback
          draggable={false}
          onContextMenu={blockContextAndDrag}
          onDragStart={blockContextAndDrag}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            const dur = resolveMediaDuration(v);
            setDuration(dur);
            if (v.videoHeight > 0) setNativeHeight(v.videoHeight);
            v.playbackRate = playbackSpeed;
            v.volume = isMuted ? 0 : volume;
            v.muted = isMuted;
            setMediaError(null);
            if (pendingRestoreRef.current) {
              const { time, shouldPlay } = pendingRestoreRef.current;
              pendingRestoreRef.current = null;
              v.currentTime = Math.min(time, dur || time);
              if (shouldPlay) {
                void v.play().catch(() => {});
              }
            }
          }}
          onDurationChange={(e) => {
            const dur = resolveMediaDuration(e.currentTarget);
            if (dur > 0) setDuration(dur);
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (!isScrubbingRef.current) {
              setCurrentTime(v.currentTime || 0);
            }
            const dur = resolveMediaDuration(v);
            if (dur > 0) setDuration(dur);
            if (v.buffered && v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            const dur = resolveMediaDuration(v);
            if (dur > 0) setDuration(dur);
            if (v.buffered && v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onPlay={() => {
            setHasStarted(true);
            setIsPlaying(true);
            setIsBuffering(false);
          }}
          onPause={() => {
            setIsPlaying(false);
            setControlsVisible(true);
          }}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onEnded={() => {
            setIsPlaying(false);
            setControlsVisible(true);
          }}
          onError={() => {
            setIsBuffering(false);
            setIsPlaying(false);
            setMediaError('Unable to stream this lesson video right now.');
          }}
          className="no-media-save h-full w-full object-contain"
        />

        {/* Protective anti-context-menu / anti-drag glass shield */}
        <div
          role="button"
          tabIndex={-1}
          aria-label={!hasStarted ? 'Tap to Play' : isPlaying ? 'Pause video' : 'Play video'}
          onClick={handleSurfaceClick}
          onDoubleClick={() => void handleToggleFullscreen()}
          onContextMenu={blockContextAndDrag}
          onDragStart={blockContextAndDrag}
          className="no-media-save absolute inset-0 z-10 cursor-pointer"
        />

        {/* Initial "Tap to Play" Curtain (Image 4 Style) */}
        {!hasStarted && !mediaError && !activeAuth.error && (
          <button
            type="button"
            disabled={activeAuth.loading || !activeSourceUrl}
            onClick={() => void togglePlay()}
            onContextMenu={blockContextAndDrag}
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-gradient-to-b from-black/80 via-black/75 to-black/85 px-4 text-center transition-colors hover:bg-black/70 disabled:cursor-wait"
          >
            <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-white/55 bg-white/10 text-white shadow-lg transition-transform hover:scale-105">
              {activeAuth.loading ? (
                <Loader2 className="h-7 w-7 animate-spin text-white" />
              ) : (
                <Play className="ml-1 h-7 w-7 fill-white/90 text-white" />
              )}
            </div>
            <span className="mt-4 text-xl font-bold tracking-tight text-white sm:text-2xl">
              {activeAuth.loading ? 'Unlocking Video...' : 'Tap to Play'}
            </span>
            <span className="mt-1 text-xs font-normal text-white/65">
              {activeAuth.loading ? 'Authorizing private stream' : 'Start watching'}
            </span>
          </button>
        )}

        {/* Top-Right Quality Readout inside HUD ("Quality: Auto [360p]") */}
        {hasStarted && !mediaError && !activeAuth.error && (
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-3 bg-gradient-to-b from-black/70 via-black/25 to-transparent px-3.5 py-2.5 transition-opacity duration-200 ${
              hudShowing ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {(isFullscreen || isTheaterExpanded) && title && (
                <p className="truncate text-xs font-medium text-white/90">{title}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-white drop-shadow-xs">
              <span>Quality:</span>
              <span className="font-semibold">
                {qualityId === 'auto' ? 'Auto' : qualityId}
              </span>
              <span className="rounded-md bg-[#00D68F] px-1.5 py-0.5 font-mono-tabular text-[11px] font-bold leading-none text-[#041B16]">
                {activeResolutionBadge}
              </span>
            </div>
          </div>
        )}

        {/* Center Error / Buffering / Rewind 10 - Play/Pause - Forward 10 Overlay */}
        {mediaError || activeAuth.error ? (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/85 px-4 text-center">
            <AlertCircle className="h-8 w-8 text-[#FF5A36]" />
            <p className="mt-2 max-w-xs text-xs text-white">{mediaError || activeAuth.error}</p>
            {!activeAuth.unauthenticated && (
              <button
                type="button"
                onClick={() => {
                  setMediaError(null);
                  videoRef.current?.load();
                }}
                className="mt-3 rounded-full bg-[#00D68F] px-5 py-2 text-xs font-semibold text-[#041B16] hover:bg-[#2EE4A6]"
              >
                Retry Video
              </button>
            )}
          </div>
        ) : hasStarted && isBuffering ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <Loader2 className="h-10 w-10 animate-spin text-white drop-shadow-md" />
          </div>
        ) : hasStarted && hudShowing ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-10 sm:gap-14"
          >
            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Rewind 10 seconds"
              className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full text-white/95 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] transition-transform hover:scale-110 active:scale-95 ${
                isFullscreen || isTheaterExpanded ? 'hidden' : 'sm:hidden'
              }`}
            >
              <SkipBack10Icon className="h-8 w-8" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlay()}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
              className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full text-white drop-shadow-[0_3px_12px_rgba(0,0,0,0.85)] transition-transform hover:scale-110 active:scale-95"
            >
              {isPlaying ? (
                <Pause className="h-10 w-10 fill-white text-white" />
              ) : (
                <Play className="ml-1 h-11 w-11 fill-white text-white" />
              )}
            </button>

            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              className={`pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full text-white/95 drop-shadow-[0_2px_8px_rgba(0,0,0,0.8)] transition-transform hover:scale-110 active:scale-95 ${
                isFullscreen || isTheaterExpanded ? 'hidden' : 'sm:hidden'
              }`}
            >
              <SkipForward10Icon className="h-8 w-8" />
            </button>
          </div>
        ) : null}

        {/* Bottom Scrubber + Control Bar (NO CC, NO PiP, NO Servers) */}
        {hasStarted && (
          <div
            onClick={(e) => e.stopPropagation()}
            onContextMenu={blockContextAndDrag}
            className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black via-black/85 to-transparent pt-3 transition-opacity duration-200 ${
              hudShowing ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            {/* Full-Width Scrubber Track with Pointer-Capture Touch/Mouse Sliding */}
            <div className="px-2 sm:px-3">
              <div
                ref={scrubberTrackRef}
                role="slider"
                tabIndex={0}
                aria-label="Seek video"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration)}
                aria-valuenow={Math.round(scrubPreviewTime ?? currentTime)}
                onPointerDown={handleScrubPointerDown}
                onPointerMove={handleScrubPointerMove}
                onPointerUp={(e) => finishScrub(e.clientX, e.pointerId, e.currentTarget)}
                onPointerCancel={(e) => finishScrub(undefined, e.pointerId, e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    e.stopPropagation();
                    seekBy(-5);
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    e.stopPropagation();
                    seekBy(5);
                  }
                }}
                className="group relative flex h-8 w-full touch-none select-none cursor-pointer items-center focus:outline-none"
              >
                <div
                  className={`relative w-full overflow-hidden rounded-full bg-white/25 transition-all ${
                    isScrubbing ? 'h-1.5' : 'h-1 group-hover:h-1.5'
                  }`}
                >
                  <progress
                    max={duration || 1}
                    value={bufferedEnd}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full [&::-moz-progress-bar]:bg-white/35 [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-white/35"
                  />
                  <progress
                    max={duration || 1}
                    value={Math.min(scrubPreviewTime ?? currentTime, duration || 1)}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full [&::-moz-progress-bar]:bg-[#00D68F] [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-[#00D68F]"
                  />
                </div>
                <input
                  type="range"
                  aria-hidden="true"
                  tabIndex={-1}
                  readOnly
                  min={0}
                  max={duration > 0 ? duration : 1}
                  step={0.05}
                  value={Math.min(scrubPreviewTime ?? currentTime, duration > 0 ? duration : 1)}
                  className={`pointer-events-none absolute inset-0 m-0 h-full w-full appearance-none bg-transparent [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#00D68F] [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00D68F] [&::-webkit-slider-thumb]:shadow-md ${
                    isScrubbing
                      ? '[&::-moz-range-thumb]:scale-125 [&::-webkit-slider-thumb]:scale-125'
                      : ''
                  }`}
                />
              </div>
            </div>

            {/* Bottom Controls Strip */}
            <div className="flex items-center justify-between gap-2 px-2 pb-1.5 pt-0.5 text-white sm:px-3 sm:pb-2">
              <div className="flex items-center gap-0.5 sm:gap-1.5">
                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className={`${
                    isFullscreen || isTheaterExpanded ? 'flex' : 'hidden sm:flex'
                  } h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15`}
                >
                  {isPlaying ? (
                    <Pause className="h-5 w-5 fill-white text-white" />
                  ) : (
                    <Play className="h-5 w-5 fill-white text-white" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(-10)}
                  aria-label="Rewind 10 seconds"
                  className={`${
                    isFullscreen || isTheaterExpanded ? 'flex' : 'hidden sm:flex'
                  } h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15`}
                >
                  <SkipBack10Icon className="h-5 w-5" />
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  aria-label="Forward 10 seconds"
                  className={`${
                    isFullscreen || isTheaterExpanded ? 'flex' : 'hidden sm:flex'
                  } h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15`}
                >
                  <SkipForward10Icon className="h-5 w-5" />
                </button>

                {/* Volume / Mute */}
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                    className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-5 w-5" />
                    ) : (
                      <Volume2 className="h-5 w-5" />
                    )}
                  </button>
                  <input
                    type="range"
                    aria-label="Volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setVolume(v);
                      if (v > 0 && isMuted) setIsMuted(false);
                    }}
                    className="hidden w-16 cursor-pointer accent-[#00D68F] md:block"
                  />
                </div>

                {/* Timestamps */}
                <span className="font-mono-tabular ml-0.5 text-xs font-medium text-white/95 sm:text-sm">
                  {formatTime(scrubPreviewTime ?? currentTime)}{' '}
                  <span className="text-white/55">/</span>{' '}
                  {formatTime(duration)}
                </span>
              </div>

              {/* Right Side: ONLY Gear Settings (Speed + Quality) & Fullscreen */}
              <div className="relative flex items-center gap-1">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsView((v) => (v === 'closed' ? 'root' : 'closed'))
                    }
                    aria-label="Playback settings: speed and quality"
                    aria-expanded={settingsView !== 'closed'}
                    className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15"
                  >
                    <Settings
                      className={`h-5 w-5 transition-transform duration-200 ${
                        settingsView !== 'closed' ? 'rotate-45 text-[#00D68F]' : ''
                      }`}
                    />
                  </button>

                  {settingsView !== 'closed' && (
                    <div className="absolute bottom-12 right-0 z-50 w-56 overflow-hidden rounded-2xl border border-white/15 bg-[#071311]/95 p-1.5 text-white shadow-2xl backdrop-blur-md">
                      {settingsView === 'root' && (
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setSettingsView('quality')}
                            className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs hover:bg-white/10"
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <Settings2 className="h-4 w-4 text-[#00D68F]" />
                              Quality
                            </span>
                            <span className="flex items-center gap-1 font-mono-tabular text-[11px] text-white/75">
                              {qualityId === 'auto' ? `Auto (${activeResolutionBadge})` : qualityId}
                              <ChevronRight className="h-3.5 w-3.5" />
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSettingsView('speed')}
                            className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs hover:bg-white/10"
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <Gauge className="h-4 w-4 text-[#FF5A36]" />
                              Speed
                            </span>
                            <span className="flex items-center gap-1 font-mono-tabular text-[11px] text-white/75">
                              {playbackSpeed === 1 ? 'Normal (1x)' : `${playbackSpeed}x`}
                              <ChevronRight className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        </div>
                      )}

                      {settingsView === 'quality' && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setSettingsView('root')}
                            className="mb-1 flex min-h-[36px] w-full items-center gap-1.5 border-b border-white/10 px-2 pb-1.5 text-xs font-semibold text-white/90 hover:text-white"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Quality
                          </button>
                          {qualityChoices.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleSelectQuality(opt.id)}
                              className={`flex min-h-[36px] w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs ${
                                qualityId === opt.id
                                  ? 'bg-[#00D68F] font-semibold text-[#041B16]'
                                  : 'text-white/90 hover:bg-white/10'
                              }`}
                            >
                              <span className="font-mono-tabular">{opt.label}</span>
                              <span className="flex items-center gap-1 text-[10px] opacity-85">
                                {opt.hint}
                                {qualityId === opt.id && <Check className="h-3.5 w-3.5" />}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      {settingsView === 'speed' && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setSettingsView('root')}
                            className="mb-1 flex min-h-[36px] w-full items-center gap-1.5 border-b border-white/10 px-2 pb-1.5 text-xs font-semibold text-white/90 hover:text-white"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Playback Speed
                          </button>
                          {SPEED_OPTIONS.map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => {
                                setPlaybackSpeed(rate);
                                setSettingsView('closed');
                              }}
                              className={`flex min-h-[36px] w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs ${
                                playbackSpeed === rate
                                  ? 'bg-[#00D68F] font-semibold text-[#041B16]'
                                  : 'text-white/90 hover:bg-white/10'
                              }`}
                            >
                              <span className="font-mono-tabular">
                                {rate === 1 ? 'Normal (1x)' : `${rate}x`}
                              </span>
                              {playbackSpeed === rate && <Check className="h-3.5 w-3.5" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Fullscreen / Auto-Landscape Rotate Button */}
                <button
                  type="button"
                  onClick={() => void handleToggleFullscreen()}
                  aria-label={isFullscreen || isTheaterExpanded ? 'Exit fullscreen' : 'Fullscreen landscape'}
                  className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/15"
                >
                  {isFullscreen || isTheaterExpanded ? (
                    <Minimize className="h-5 w-5" />
                  ) : (
                    <Maximize className="h-5 w-5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
