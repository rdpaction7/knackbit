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
import {
  detectSourceServerNumber,
  useAuthorizedPrivateMediaUrl,
} from '@/src/services/courseFilesService';
import {
  clampTimeRangesToDuration,
  computeWatchedRatio,
  getMaxWatchedEnd,
  MEDIA_COMPLETION_RATIO,
  mergeTimeRanges,
  SEEK_AHEAD_TOLERANCE_SEC,
  type TimeRange,
} from '@/src/lib/lessonWatchProgress';

export interface MediaWatchSnapshot {
  watchedRatio: number;
  watchedSeconds: number;
  duration: number;
  currentTime: number;
  ranges: TimeRange[];
}

export interface ProtectedVideoPlayerProps {
  src: string;
  altSrc?: string;
  poster?: string;
  title?: string;
  viewerLabel?: string;
  sourceHint?: string;
  compact?: boolean;
  preventSkipAhead?: boolean;
  initialWatchedRanges?: TimeRange[];
  initialResumeTime?: number;
  onWatchProgress?: (snapshot: MediaWatchSnapshot) => void;
  onVerifiedComplete?: (snapshot: MediaWatchSnapshot) => void;
  onFirstPlay?: () => void;
  onEnded?: () => void;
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
  sourceHint,
  compact = false,
  preventSkipAhead = false,
  initialWatchedRanges,
  initialResumeTime = 0,
  onWatchProgress,
  onVerifiedComplete,
  onFirstPlay,
  onEnded,
}: ProtectedVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const skipNoticeTimerRef = useRef<number | null>(null);
  const pendingRestoreRef = useRef<{ time: number; shouldPlay: boolean } | null>(null);
  const reportedPlayRef = useRef(false);

  // Verified watch-time tracking refs
  const watchedRangesRef = useRef<TimeRange[]>(initialWatchedRanges ? [...initialWatchedRanges] : []);
  const lastTrackedTimeRef = useRef<number | null>(null);
  const lastTrackedWallRef = useRef<number>(0);
  const lastProgressEmitRef = useRef<number>(0);
  const verifiedCompleteFiredRef = useRef<boolean>(false);
  const resumedOnceRef = useRef<boolean>(false);
  const currentDurationRef = useRef<number>(0);
  const currentPosRef = useRef<number>(0);
  const onWatchProgressRef = useRef(onWatchProgress);
  onWatchProgressRef.current = onWatchProgress;
  const onVerifiedCompleteRef = useRef(onVerifiedComplete);
  onVerifiedCompleteRef.current = onVerifiedComplete;

  const [hasStarted, setHasStarted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [maxWatchedEnd, setMaxWatchedEnd] = useState(() =>
    initialWatchedRanges ? getMaxWatchedEnd(initialWatchedRanges) : 0
  );
  const [skipNotice, setSkipNotice] = useState(false);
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
  const serverNumber = useMemo(
    () => detectSourceServerNumber(activeSourceUrl, rawActiveSourceUrl, sourceHint),
    [activeSourceUrl, rawActiveSourceUrl, sourceHint]
  );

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

  const flashSkipNotice = useCallback(() => {
    setSkipNotice(true);
    if (skipNoticeTimerRef.current !== null) {
      window.clearTimeout(skipNoticeTimerRef.current);
    }
    skipNoticeTimerRef.current = window.setTimeout(() => {
      setSkipNotice(false);
    }, 1800);
  }, []);

  const buildWatchSnapshot = useCallback((dur: number, pos: number): MediaWatchSnapshot => {
    const safeRanges = dur > 0 ? clampTimeRangesToDuration(watchedRangesRef.current, dur) : watchedRangesRef.current;
    const ratio = computeWatchedRatio(safeRanges, dur);
    return {
      watchedRatio: ratio,
      watchedSeconds: ratio * dur,
      duration: dur,
      currentTime: pos,
      ranges: safeRanges,
    };
  }, []);

  const emitWatchProgress = useCallback(
    (dur: number, pos: number, force = false) => {
      if (dur <= 0 || !onWatchProgressRef.current) return;
      const now = performance.now();
      if (!force && now - lastProgressEmitRef.current < 850) return;
      lastProgressEmitRef.current = now;
      onWatchProgressRef.current(buildWatchSnapshot(dur, pos));
    },
    [buildWatchSnapshot]
  );

  // Flush progress on unmount
  useEffect(() => {
    return () => {
      if (skipNoticeTimerRef.current !== null) {
        window.clearTimeout(skipNoticeTimerRef.current);
      }
      if (currentDurationRef.current > 0 && onWatchProgressRef.current) {
        onWatchProgressRef.current(
          buildWatchSnapshot(currentDurationRef.current, currentPosRef.current)
        );
      }
    };
  }, [buildWatchSnapshot]);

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
    setSkipNotice(false);
    isScrubbingRef.current = false;
    scrubPreviewRef.current = null;
    pendingRestoreRef.current = null;
    reportedPlayRef.current = false;
    watchedRangesRef.current = initialWatchedRanges ? [...initialWatchedRanges] : [];
    setMaxWatchedEnd(initialWatchedRanges ? getMaxWatchedEnd(initialWatchedRanges) : 0);
    lastTrackedTimeRef.current = null;
    lastTrackedWallRef.current = 0;
    lastProgressEmitRef.current = 0;
    verifiedCompleteFiredRef.current = false;
    resumedOnceRef.current = false;
    currentDurationRef.current = 0;
    currentPosRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  const getMaxAllowedSeek = useCallback(
    (maxDur: number): number => {
      if (!preventSkipAhead) return maxDur;
      const maxWatched = getMaxWatchedEnd(watchedRangesRef.current);
      return Math.min(maxDur, Math.max(0, maxWatched + SEEK_AHEAD_TOLERANCE_SEC));
    },
    [preventSkipAhead]
  );

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const el = videoRef.current;
      if (!el) return;
      const maxDur = resolveMediaDuration(el) || duration;
      if (!maxDur) return;
      let next = Math.max(0, Math.min(maxDur, el.currentTime + deltaSeconds));
      if (preventSkipAhead && deltaSeconds > 0) {
        const cap = getMaxAllowedSeek(maxDur);
        if (next > cap + 0.25) {
          next = cap;
          flashSkipNotice();
        }
      }
      el.currentTime = next;
      lastTrackedTimeRef.current = next;
      lastTrackedWallRef.current = performance.now();
      setCurrentTime(next);
      currentPosRef.current = next;
      revealControls();
    },
    [duration, flashSkipNotice, getMaxAllowedSeek, preventSkipAhead, resolveMediaDuration, revealControls]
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
      let target = clamped * maxDur;
      if (preventSkipAhead) {
        const cap = getMaxAllowedSeek(maxDur);
        if (target > cap + 0.25) {
          target = cap;
          flashSkipNotice();
        }
      }
      return target;
    },
    [duration, flashSkipNotice, getMaxAllowedSeek, preventSkipAhead, resolveMediaDuration]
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
      lastTrackedTimeRef.current = resolved;
      lastTrackedWallRef.current = performance.now();
      setCurrentTime(resolved);
      currentPosRef.current = resolved;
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
    : 'relative w-full overflow-hidden rounded-xl bg-black ring-1 ring-black/10 dark:ring-white/10 no-media-save';

  const stageSizeClasses =
    isFullscreen || isTheaterExpanded
      ? 'h-full w-full flex-1 bg-black'
      : compact
      ? 'aspect-video max-h-60 w-full bg-black'
      : 'aspect-video w-full bg-black';

  const hudShowing = hasStarted && (controlsVisible || !isPlaying || settingsView !== 'closed');

  if (!src?.trim() && !altSrc?.trim()) {
    return null;
  }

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
            currentDurationRef.current = dur;
            if (dur > 0) {
              watchedRangesRef.current = clampTimeRangesToDuration(watchedRangesRef.current, dur);
              setMaxWatchedEnd(getMaxWatchedEnd(watchedRangesRef.current));
            }
            if (v.videoHeight > 0) setNativeHeight(v.videoHeight);
            v.playbackRate = playbackSpeed;
            v.volume = isMuted ? 0 : volume;
            v.muted = isMuted;
            setMediaError(null);
            if (pendingRestoreRef.current) {
              const { time, shouldPlay } = pendingRestoreRef.current;
              pendingRestoreRef.current = null;
              v.currentTime = Math.min(time, dur || time);
              lastTrackedTimeRef.current = v.currentTime;
              lastTrackedWallRef.current = performance.now();
              if (shouldPlay) {
                void v.play().catch(() => {});
              }
            } else if (!resumedOnceRef.current && initialResumeTime > 1 && dur > 0 && initialResumeTime < dur - 2) {
              resumedOnceRef.current = true;
              const safeResume = preventSkipAhead
                ? Math.min(initialResumeTime, getMaxWatchedEnd(watchedRangesRef.current) || initialResumeTime)
                : initialResumeTime;
              if (safeResume > 1) {
                v.currentTime = safeResume;
                setCurrentTime(safeResume);
                currentPosRef.current = safeResume;
                lastTrackedTimeRef.current = safeResume;
                lastTrackedWallRef.current = performance.now();
              }
            }
          }}
          onDurationChange={(e) => {
            const dur = resolveMediaDuration(e.currentTarget);
            if (dur > 0) {
              setDuration(dur);
              currentDurationRef.current = dur;
            }
          }}
          onSeeking={(e) => {
            const v = e.currentTarget;
            const maxDur = resolveMediaDuration(v) || duration;
            if (preventSkipAhead && maxDur > 0) {
              const cap = getMaxAllowedSeek(maxDur);
              if (v.currentTime > cap + 1.5) {
                v.currentTime = getMaxWatchedEnd(watchedRangesRef.current);
                flashSkipNotice();
              }
            }
            lastTrackedTimeRef.current = v.currentTime;
            lastTrackedWallRef.current = performance.now();
          }}
          onSeeked={(e) => {
            const v = e.currentTarget;
            lastTrackedTimeRef.current = v.currentTime;
            lastTrackedWallRef.current = performance.now();
            currentPosRef.current = v.currentTime;
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            const curr = v.currentTime || 0;
            currentPosRef.current = curr;
            if (!isScrubbingRef.current) {
              setCurrentTime(curr);
            }
            const dur = resolveMediaDuration(v);
            if (dur > 0) {
              setDuration(dur);
              currentDurationRef.current = dur;
            }
            if (v.buffered && v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }

            // Anti-cheat real-time watched interval tracking
            const now = performance.now();
            const prevTime = lastTrackedTimeRef.current;
            const prevWall = lastTrackedWallRef.current;
            if (!v.seeking && !v.paused && prevTime !== null && prevWall > 0 && dur > 0) {
              const delta = curr - prevTime;
              const wallDelta = Math.max(0.05, (now - prevWall) / 1000);
              const maxLegitDelta = Math.max(1.5, wallDelta * (v.playbackRate || 1) * 1.6);

              if (preventSkipAhead && delta > maxLegitDelta && curr > getMaxAllowedSeek(dur) + 1.5) {
                v.currentTime = getMaxWatchedEnd(watchedRangesRef.current);
                lastTrackedTimeRef.current = v.currentTime;
                lastTrackedWallRef.current = now;
                flashSkipNotice();
                return;
              }

              if (delta > 0 && delta <= maxLegitDelta) {
                watchedRangesRef.current = mergeTimeRanges([
                  ...watchedRangesRef.current,
                  [prevTime, curr],
                ]);
                const nextMax = getMaxWatchedEnd(watchedRangesRef.current);
                setMaxWatchedEnd(nextMax);
                emitWatchProgress(dur, curr);

                const snap = buildWatchSnapshot(dur, curr);
                if (
                  !verifiedCompleteFiredRef.current &&
                  snap.watchedRatio >= MEDIA_COMPLETION_RATIO &&
                  curr >= dur - 1.5
                ) {
                  verifiedCompleteFiredRef.current = true;
                  onWatchProgressRef.current?.(snap);
                  onVerifiedCompleteRef.current?.(snap);
                }
              }
            }
            lastTrackedTimeRef.current = curr;
            lastTrackedWallRef.current = now;
          }}
          onProgress={(e) => {
            const v = e.currentTarget;
            const dur = resolveMediaDuration(v);
            if (dur > 0) {
              setDuration(dur);
              currentDurationRef.current = dur;
            }
            if (v.buffered && v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
          }}
          onPlay={() => {
            setHasStarted(true);
            setIsPlaying(true);
            setIsBuffering(false);
            lastTrackedTimeRef.current = videoRef.current?.currentTime ?? 0;
            lastTrackedWallRef.current = performance.now();
            if (!reportedPlayRef.current) {
              reportedPlayRef.current = true;
              onFirstPlay?.();
            }
          }}
          onPause={() => {
            setIsPlaying(false);
            setControlsVisible(true);
            lastTrackedTimeRef.current = null;
            if (currentDurationRef.current > 0) {
              emitWatchProgress(currentDurationRef.current, currentPosRef.current, true);
            }
          }}
          onWaiting={() => setIsBuffering(true)}
          onCanPlay={() => setIsBuffering(false)}
          onEnded={() => {
            const v = videoRef.current;
            const dur = v ? resolveMediaDuration(v) || currentDurationRef.current : currentDurationRef.current;
            const prevTime = lastTrackedTimeRef.current;
            if (dur > 0 && prevTime !== null && dur - prevTime > 0 && dur - prevTime <= 3) {
              watchedRangesRef.current = mergeTimeRanges([...watchedRangesRef.current, [prevTime, dur]]);
              setMaxWatchedEnd(getMaxWatchedEnd(watchedRangesRef.current));
            }
            setIsPlaying(false);
            setControlsVisible(true);
            lastTrackedTimeRef.current = null;
            if (dur > 0) {
              const snap = buildWatchSnapshot(dur, dur);
              onWatchProgressRef.current?.(snap);
              if (!verifiedCompleteFiredRef.current && snap.watchedRatio >= MEDIA_COMPLETION_RATIO) {
                verifiedCompleteFiredRef.current = true;
                onVerifiedCompleteRef.current?.(snap);
              }
            }
            onEnded?.();
          }}
          onError={() => {
            setIsBuffering(false);
            setIsPlaying(false);
            setMediaError('Unable to stream this lesson video right now.');
          }}
          className="no-media-save h-full w-full object-contain"
        />

        {/* Protective anti-context-menu / anti-drag surface */}
        <div
          role="button"
          tabIndex={-1}
          aria-label={!hasStarted ? 'Play video' : isPlaying ? 'Pause video' : 'Play video'}
          onClick={handleSurfaceClick}
          onDoubleClick={() => void handleToggleFullscreen()}
          onContextMenu={blockContextAndDrag}
          onDragStart={blockContextAndDrag}
          className="no-media-save absolute inset-0 z-10 cursor-pointer"
        />

        {/* Minimalistic Start Play Overlay */}
        {!hasStarted && !mediaError && !activeAuth.error && (
          <button
            type="button"
            disabled={activeAuth.loading || !activeSourceUrl}
            onClick={() => void togglePlay()}
            onContextMenu={blockContextAndDrag}
            aria-label={activeAuth.loading ? 'Unlocking video' : 'Play video'}
            className="group absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/35 px-4 transition-colors hover:bg-black/25 disabled:cursor-wait"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-black/55 text-white backdrop-blur-sm transition-transform duration-150 group-hover:scale-105 sm:h-14 sm:w-14">
              {activeAuth.loading ? (
                <Loader2 className="h-5 w-5 animate-spin text-white" />
              ) : (
                <Play className="ml-0.5 h-5 w-5 fill-white text-white sm:h-6 sm:w-6" />
              )}
            </span>
            {activeAuth.loading && (
              <span className="mt-2.5 text-[11px] font-medium tracking-wide text-white/75">
                Loading video...
              </span>
            )}
          </button>
        )}

        {/* Tiny Auto-Hiding Server Number (1 = IA, 2 = B2) */}
        {hasStarted && !mediaError && !activeAuth.error && serverNumber && (
          <span
            aria-hidden="true"
            className={`font-mono-tabular pointer-events-none absolute right-2.5 top-2 z-20 select-none text-[9px] font-medium leading-none text-white/35 transition-opacity duration-200 ${
              hudShowing ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {serverNumber}
          </span>
        )}

        {/* Quiet Title Header (Fullscreen / Theater only) */}
        {hasStarted && !mediaError && !activeAuth.error && (isFullscreen || isTheaterExpanded) && title && (
          <div
            className={`pointer-events-none absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/65 to-transparent px-4 py-3 transition-opacity duration-200 ${
              hudShowing ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <p className="truncate text-xs font-medium text-white/90">{title}</p>
          </div>
        )}

        {/* Minimal Center State (Error, Buffering, or Quiet Paused Play) */}
        {mediaError || activeAuth.error ? (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/80 px-4 text-center">
            <AlertCircle className="h-6 w-6 text-[#FF5A36]" />
            <p className="mt-2 max-w-xs text-xs text-white/85">{mediaError || activeAuth.error}</p>
            {!activeAuth.unauthenticated && (
              <button
                type="button"
                onClick={() => {
                  setMediaError(null);
                  videoRef.current?.load();
                }}
                className="mt-3 rounded-full bg-white/15 px-4 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/25"
              >
                Retry
              </button>
            )}
          </div>
        ) : hasStarted && isBuffering ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-white/90" />
          </div>
        ) : hasStarted && !isPlaying && !isScrubbing ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void togglePlay();
              }}
              aria-label="Resume video"
              className="pointer-events-auto flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-sm transition-transform hover:scale-105 active:scale-95"
            >
              <Play className="ml-0.5 h-5 w-5 fill-white text-white" />
            </button>
          </div>
        ) : null}

        {/* Brief Anti-Skip Feedback */}
        {skipNotice && (
          <div className="pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-center px-3">
            <span className="rounded-full bg-black/75 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-sm">
              Watch full lesson to skip ahead
            </span>
          </div>
        )}

        {/* Minimal Bottom Scrubber + Control Bar */}
        {hasStarted && (
          <div
            onClick={(e) => e.stopPropagation()}
            onContextMenu={blockContextAndDrag}
            className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/85 via-black/40 to-transparent pt-6 transition-opacity duration-200 ${
              hudShowing ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            {/* Slim Scrubber Track */}
            <div className="px-3">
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
                className="group relative flex h-6 w-full touch-none select-none cursor-pointer items-center focus:outline-none"
              >
                <div
                  className={`relative w-full overflow-hidden rounded-full bg-white/25 transition-all duration-150 ${
                    isScrubbing ? 'h-[5px]' : 'h-[3px] group-hover:h-[5px]'
                  }`}
                >
                  <progress
                    max={duration || 1}
                    value={bufferedEnd}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full [&::-moz-progress-bar]:bg-white/30 [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-white/30"
                  />
                  {preventSkipAhead && duration > 0 && maxWatchedEnd > 0 && maxWatchedEnd < duration && (
                    <progress
                      max={duration}
                      value={maxWatchedEnd}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 h-full w-full [&::-moz-progress-bar]:bg-white/45 [&::-webkit-progress-bar]:bg-transparent [&::-webkit-progress-value]:bg-white/45"
                    />
                  )}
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
                  className={`pointer-events-none absolute inset-0 m-0 h-full w-full appearance-none bg-transparent opacity-0 transition-opacity group-hover:opacity-100 [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-[#00D68F] [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00D68F] ${
                    isScrubbing
                      ? 'opacity-100 [&::-moz-range-thumb]:scale-125 [&::-webkit-slider-thumb]:scale-125'
                      : ''
                  }`}
                />
              </div>
            </div>

            {/* Clean Single-Row Controls */}
            <div className="flex items-center justify-between gap-2 px-2 pb-2 text-white/90 sm:px-3">
              <div className="flex min-w-0 items-center gap-0.5 sm:gap-1">
                <button
                  type="button"
                  onClick={() => void togglePlay()}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-white transition-colors hover:bg-white/10"
                >
                  {isPlaying ? (
                    <Pause className="h-[18px] w-[18px] fill-white text-white" />
                  ) : (
                    <Play className="ml-0.5 h-[18px] w-[18px] fill-white text-white" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(-10)}
                  aria-label="Rewind 10 seconds"
                  className="hidden h-9 w-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                >
                  <SkipBack10Icon className="h-[18px] w-[18px]" />
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  aria-label="Forward 10 seconds"
                  className="hidden h-9 w-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white sm:flex"
                >
                  <SkipForward10Icon className="h-[18px] w-[18px]" />
                </button>

                {/* Hover-reveal Volume */}
                <div className="group/vol flex items-center">
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    aria-label={isMuted || volume === 0 ? 'Unmute' : 'Mute'}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="h-[18px] w-[18px]" />
                    ) : (
                      <Volume2 className="h-[18px] w-[18px]" />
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
                    className="hidden w-0 cursor-pointer accent-[#00D68F] opacity-0 transition-all duration-200 focus-visible:w-16 focus-visible:opacity-100 group-hover/vol:w-16 group-hover/vol:opacity-100 md:block"
                  />
                </div>

                {/* Crisp Tabular Time */}
                <span className="font-mono-tabular ml-1 truncate text-[11px] font-medium text-white/85 sm:text-xs">
                  {formatTime(scrubPreviewTime ?? currentTime)}
                  <span className="mx-1 text-white/40">/</span>
                  <span className="text-white/60">{formatTime(duration)}</span>
                </span>
              </div>

              {/* Right Side: Minimal Settings & Fullscreen */}
              <div className="relative flex shrink-0 items-center gap-0.5">
                <div className="relative">
                  <button
                    type="button"
                    onClick={() =>
                      setSettingsView((v) => (v === 'closed' ? 'root' : 'closed'))
                    }
                    aria-label="Playback settings"
                    aria-expanded={settingsView !== 'closed'}
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                  >
                    <Settings
                      className={`h-[17px] w-[17px] transition-transform duration-200 ${
                        settingsView !== 'closed' ? 'rotate-45 text-[#00D68F]' : ''
                      }`}
                    />
                  </button>

                  {settingsView !== 'closed' && (
                    <div className="absolute bottom-11 right-0 z-50 w-44 overflow-hidden rounded-xl border border-white/10 bg-[#071311]/95 p-1 text-white shadow-xl backdrop-blur-md">
                      {settingsView === 'root' && (
                        <div className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => setSettingsView('quality')}
                            className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
                          >
                            <span className="flex items-center gap-2 font-medium text-white/90">
                              <Settings2 className="h-3.5 w-3.5 text-white/60" />
                              Quality
                            </span>
                            <span className="flex items-center gap-1 font-mono-tabular text-[11px] text-white/60">
                              {qualityId === 'auto' ? activeResolutionBadge : qualityId}
                              <ChevronRight className="h-3 w-3" />
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSettingsView('speed')}
                            className="flex min-h-[36px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs hover:bg-white/10"
                          >
                            <span className="flex items-center gap-2 font-medium text-white/90">
                              <Gauge className="h-3.5 w-3.5 text-white/60" />
                              Speed
                            </span>
                            <span className="flex items-center gap-1 font-mono-tabular text-[11px] text-white/60">
                              {playbackSpeed === 1 ? '1x' : `${playbackSpeed}x`}
                              <ChevronRight className="h-3 w-3" />
                            </span>
                          </button>
                        </div>
                      )}

                      {settingsView === 'quality' && (
                        <div>
                          <button
                            type="button"
                            onClick={() => setSettingsView('root')}
                            className="mb-1 flex min-h-[32px] w-full items-center gap-1.5 border-b border-white/10 px-2 pb-1 text-[11px] font-semibold text-white/75 hover:text-white"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Quality
                          </button>
                          {qualityChoices.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleSelectQuality(opt.id)}
                              className={`flex min-h-[32px] w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-xs ${
                                qualityId === opt.id
                                  ? 'bg-white/10 font-semibold text-[#00D68F]'
                                  : 'text-white/85 hover:bg-white/10'
                              }`}
                            >
                              <span className="font-mono-tabular">{opt.label}</span>
                              <span className="flex items-center gap-1 text-[10px] opacity-80">
                                {opt.hint}
                                {qualityId === opt.id && <Check className="h-3 w-3 text-[#00D68F]" />}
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
                            className="mb-1 flex min-h-[32px] w-full items-center gap-1.5 border-b border-white/10 px-2 pb-1 text-[11px] font-semibold text-white/75 hover:text-white"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                            Speed
                          </button>
                          {SPEED_OPTIONS.map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => {
                                setPlaybackSpeed(rate);
                                setSettingsView('closed');
                              }}
                              className={`flex min-h-[32px] w-full items-center justify-between rounded-lg px-2.5 py-1 text-xs ${
                                playbackSpeed === rate
                                  ? 'bg-white/10 font-semibold text-[#00D68F]'
                                  : 'text-white/85 hover:bg-white/10'
                              }`}
                            >
                              <span className="font-mono-tabular">
                                {rate === 1 ? '1x' : `${rate}x`}
                              </span>
                              {playbackSpeed === rate && <Check className="h-3 w-3 text-[#00D68F]" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Fullscreen Toggle */}
                <button
                  type="button"
                  onClick={() => void handleToggleFullscreen()}
                  aria-label={isFullscreen || isTheaterExpanded ? 'Exit fullscreen' : 'Fullscreen'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-white/85 transition-colors hover:bg-white/10 hover:text-white"
                >
                  {isFullscreen || isTheaterExpanded ? (
                    <Minimize className="h-[17px] w-[17px]" />
                  ) : (
                    <Maximize className="h-[17px] w-[17px]" />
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
