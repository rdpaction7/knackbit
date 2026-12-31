import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  FileText,
  Flag,
  Gauge,
  Headphones,
  Image as ImageIcon,
  Lock,
  Paperclip,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { ProtectedVideoPlayer, type MediaWatchSnapshot } from '@/src/components/ui/ProtectedVideoPlayer';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { CourseFilesManager } from '@/src/components/courses/CourseFilesManager';
import { LessonQAPanel } from '@/src/components/courses/LessonQAPanel';
import { FollowCreatorButton } from '@/src/components/courses/WaitlistFollowBar';
import { listMyFollowingCreatorIds } from '@/src/services/growthService';
import { CertificatePreviewModal } from '@/src/components/certificates/CertificatePreviewCard';
import { RateTargetPanel } from '@/src/components/ratings/StarRating';
import { useToast } from '@/src/components/ui/Toast';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import { GENERATED_IMAGES } from '@/src/lib/constants';
import { EMBEDDED_COURSE_LESSONS, isEmbeddedCourseId } from '@/src/lib/embeddedCourses';
import { parseCourseMetaFromDescription } from '@/src/lib/courseMeta';
import { downloadCertificatePdf } from '@/src/lib/certificatePdf';
import {
  clampTimeRangesToDuration,
  computeRequiredReadingSeconds,
  computeWatchedRatio,
  getMaxWatchedEnd,
  loadLessonWatchState,
  MEDIA_COMPLETION_RATIO,
  mergeTimeRanges,
  saveLessonWatchState,
  SEEK_AHEAD_TOLERANCE_SEC,
  type SavedLessonWatchState,
  type TimeRange,
} from '@/src/lib/lessonWatchProgress';
import { resolveInlineMediaUrl } from '@/src/services/apiService';
import {
  detectSourceServerNumber,
  useAuthorizedPrivateMediaUrl,
} from '@/src/services/courseFilesService';
import {
  claimCompletedCourseCertificate,
  deleteSingleCourseLesson,
  getCertificateById,
  getCourseCertificateSetting,
  getCourseProgress,
  listCourseLessons,
  markLessonCompletedAndMaybeIssueCertificate,
} from '@/src/services/firestoreService';
import type { Certificate, Course, CourseLesson, CourseProgress, LessonAsset, LessonContentType } from '@/src/types';

export function detectExplicitMediaKind(filename: string, url = ''): LessonContentType | null {
  const trimmedUrl = (url || '').trim();
  const target = `${filename} ${trimmedUrl}`.toLowerCase();
  if (/^data:video\//i.test(trimmedUrl)) return 'video';
  if (/^data:audio\//i.test(trimmedUrl)) return 'audio';
  if (/^data:image\//i.test(trimmedUrl)) return 'image';
  if (/\.(mp4|webm|mov|m4v|mkv|ogv)(\?|#|&|$)/.test(target)) return 'video';
  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?|#|&|$)/.test(target)) return 'audio';
  if (/\.(png|jpe?g|webp|gif|svg|avif)(\?|#|&|$)/.test(target)) return 'image';
  if (/\.(pdf|docx?|pptx?|xlsx?|txt|md|csv)(\?|#|&|$)/.test(target)) return 'document';
  return null;
}

export function inferLessonTypeFromFilename(filename: string, url = ''): LessonContentType {
  return detectExplicitMediaKind(filename, url) || 'document';
}

function buildFallbackLessons(course: Course): CourseLesson[] {
  const embedded = EMBEDDED_COURSE_LESSONS[course.id];
  if (embedded && embedded.length > 0) return embedded;

  const { cleanDescription } = parseCourseMetaFromDescription(course.description);
  const built: CourseLesson[] = [];
  let orderCounter = 1;

  if (course.previewVideoUrl) {
    built.push({
      id: `${course.id}_preview`,
      courseId: course.id,
      creatorId: course.creatorId,
      order: orderCounter++,
      title: 'Course Introduction & Overview',
      contentType: 'video',
      mediaUrl: course.previewVideoUrl,
      altMediaUrl: '',
      filename: 'Course Preview',
      durationLabel: 'Preview',
      notes: cleanDescription,
      isFreePreview: true,
      createdAt: null,
      updatedAt: null,
    });
  }

  if (course.assetUrl) {
    const inferred = inferLessonTypeFromFilename(course.assetFilename, course.assetUrl);
    built.push({
      id: `${course.id}_primary_material`,
      courseId: course.id,
      creatorId: course.creatorId,
      order: orderCounter++,
      title: course.assetFilename
        ? course.assetFilename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
        : 'Core Studio Lesson',
      contentType: inferred,
      mediaUrl: course.assetUrl,
      altMediaUrl: '',
      filename: course.assetFilename,
      durationLabel: inferred === 'video' ? 'Main Lesson' : 'Studio Material',
      notes: course.syllabusSummary || cleanDescription,
      isFreePreview: course.price === 0,
      createdAt: null,
      updatedAt: null,
    });
  }

  const syllabusParts = (course.syllabusSummary || '')
    .split(/[·\n]+/)
    .map((s) => s.replace(/^(module|lesson)\s*\d+\s*[:.-]\s*/i, '').trim())
    .filter(Boolean);

  if (syllabusParts.length > 0 && built.length === 0) {
    syllabusParts.forEach((part, idx) => {
      built.push({
        id: `${course.id}_mod_${idx + 1}`,
        courseId: course.id,
        creatorId: course.creatorId,
        order: orderCounter++,
        title: part,
        contentType: 'article',
        mediaUrl: idx === 0 ? course.thumbnailUrl : '',
        altMediaUrl: '',
        filename: '',
        durationLabel: 'Lesson Guide',
        notes: `${part}\n\n${cleanDescription}`,
        isFreePreview: idx === 0 && course.price === 0,
        createdAt: null,
        updatedAt: null,
      });
    });
  } else if (syllabusParts.length > 1) {
    syllabusParts.slice(built.length).forEach((part, idx) => {
      built.push({
        id: `${course.id}_outline_${idx + 1}`,
        courseId: course.id,
        creatorId: course.creatorId,
        order: orderCounter++,
        title: part,
        contentType: 'article',
        mediaUrl: '',
        altMediaUrl: '',
        filename: '',
        durationLabel: 'Study Notes',
        notes: `${part}\n\n${cleanDescription}`,
        isFreePreview: course.price === 0,
        createdAt: null,
        updatedAt: null,
      });
    });
  }

  if (built.length === 0) {
    built.push({
      id: `${course.id}_overview`,
      courseId: course.id,
      creatorId: course.creatorId,
      order: 1,
      title: course.title,
      contentType: 'article',
      mediaUrl: course.thumbnailUrl,
      altMediaUrl: '',
      filename: '',
      durationLabel: 'Overview',
      notes: cleanDescription,
      isFreePreview: course.price === 0,
      createdAt: null,
      updatedAt: null,
    });
  }

  return built;
}

function withCourseMediaFallbacks(
  course: Course,
  entries: Array<CourseLesson & { lockedPlaceholder?: boolean }>,
  canAccessAll: boolean
): Array<CourseLesson & { lockedPlaceholder?: boolean }> {
  if (entries.length === 0) return entries;
  const first = entries[0];
  if ((first.mediaUrl || '').trim() || first.lockedPlaceholder) return entries;

  const previewUrl = (course.previewVideoUrl || '').trim();
  const previewKind = previewUrl ? detectExplicitMediaKind('', previewUrl) : null;
  const usablePreviewUrl =
    previewUrl && previewKind !== 'image' && previewKind !== 'document' ? previewUrl : '';

  const fallbackMedia = canAccessAll
    ? usablePreviewUrl || (entries.length === 1 ? (course.assetUrl || '').trim() : '')
    : usablePreviewUrl;
  if (!fallbackMedia) return entries;

  const isPreview = Boolean(usablePreviewUrl && fallbackMedia === usablePreviewUrl);
  const detected = isPreview
    ? 'video'
    : detectExplicitMediaKind(first.filename || course.assetFilename || '', fallbackMedia);

  // Never inject an asset of an incompatible kind into a lesson that declared video/audio
  if (!isPreview && !detected && (first.contentType === 'video' || first.contentType === 'audio')) {
    return entries;
  }

  const nextFirst: CourseLesson & { lockedPlaceholder?: boolean } = {
    ...first,
    mediaUrl: fallbackMedia,
    filename: first.filename || (isPreview ? 'Course Preview.mp4' : course.assetFilename || ''),
    contentType: detected || first.contentType,
  };
  return [nextFirst, ...entries.slice(1)];
}

function buildCurriculumEntries(
  course: Course,
  fetchedLessons: CourseLesson[],
  canAccessAll: boolean
): Array<CourseLesson & { lockedPlaceholder?: boolean }> {
  if (EMBEDDED_COURSE_LESSONS[course.id]) {
    return EMBEDDED_COURSE_LESSONS[course.id];
  }

  if (canAccessAll) {
    if (fetchedLessons.length > 0) return withCourseMediaFallbacks(course, fetchedLessons, true);
    return buildFallbackLessons(course);
  }

  // User has NOT unlocked a paid course yet: merge unlocked preview lessons with locked outline placeholders
  const syllabusTitles = (course.syllabusSummary || '')
    .split(/[·\n]+/)
    .map((s) => s.replace(/^(module|lesson)\s*\d+\s*[:.-]\s*/i, '').trim())
    .filter(Boolean);

  if (fetchedLessons.length > 0) {
    const byOrder = new Map<number, CourseLesson>();
    fetchedLessons.forEach((l) => byOrder.set(l.order, l));
    const totalCount = Math.max(syllabusTitles.length, ...fetchedLessons.map((l) => l.order));
    const merged: Array<CourseLesson & { lockedPlaceholder?: boolean }> = [];
    for (let i = 1; i <= totalCount; i++) {
      const existing = byOrder.get(i);
      if (existing) {
        merged.push(existing);
      } else {
        merged.push({
          id: `${course.id}_locked_${i}`,
          courseId: course.id,
          creatorId: course.creatorId,
          order: i,
          title: syllabusTitles[i - 1] || `Lesson ${i}`,
          contentType: 'video',
          mediaUrl: '',
          altMediaUrl: '',
          filename: '',
          durationLabel: 'Enrolled Only',
          notes: '',
          isFreePreview: false,
          lockedPlaceholder: true,
          createdAt: null,
          updatedAt: null,
        });
      }
    }
    return withCourseMediaFallbacks(course, merged, false);
  }

  // No free preview lessons on a locked paid course: never expose private assetUrl!
  const lockedEntries: Array<CourseLesson & { lockedPlaceholder?: boolean }> = [];
  if (course.previewVideoUrl) {
    lockedEntries.push({
      id: `${course.id}_preview`,
      courseId: course.id,
      creatorId: course.creatorId,
      order: 1,
      title: 'Course Trailer & Preview',
      contentType: 'video',
      mediaUrl: course.previewVideoUrl,
      altMediaUrl: '',
      filename: 'Course Preview',
      durationLabel: 'Preview',
      notes: parseCourseMetaFromDescription(course.description).cleanDescription,
      isFreePreview: true,
      createdAt: null,
      updatedAt: null,
    });
  }
  const startOrder = lockedEntries.length + 1;
  const count = Math.max(1, syllabusTitles.length);
  for (let i = 0; i < count; i++) {
    lockedEntries.push({
      id: `${course.id}_locked_${startOrder + i}`,
      courseId: course.id,
      creatorId: course.creatorId,
      order: startOrder + i,
      title: syllabusTitles[i] || (count === 1 ? 'Full Course Content' : `Lesson ${startOrder + i}`),
      contentType: 'video',
      mediaUrl: '',
      altMediaUrl: '',
      filename: '',
      durationLabel: 'Enrolled Only',
      notes: '',
      isFreePreview: false,
      lockedPlaceholder: true,
      createdAt: null,
      updatedAt: null,
    });
  }
  return lockedEntries;
}

function lessonTypeLabel(type: LessonContentType): string {
  switch (type) {
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'image':
      return 'Visual Plate';
    case 'document':
      return 'Document';
    default:
      return 'Lesson';
  }
}

function LessonTypeIcon({ type }: { type: LessonContentType }) {
  if (type === 'video') return <Video className="h-3.5 w-3.5 shrink-0" />;
  if (type === 'audio') return <Headphones className="h-3.5 w-3.5 shrink-0" />;
  if (type === 'image') return <ImageIcon className="h-3.5 w-3.5 shrink-0" />;
  if (type === 'document') return <FileText className="h-3.5 w-3.5 shrink-0" />;
  return <BookOpen className="h-3.5 w-3.5 shrink-0" />;
}

function ProtectedAudioPlayer({
  src,
  title,
  preventSkipAhead = false,
  initialWatchedRanges,
  initialResumeTime = 0,
  onWatchProgress,
  onVerifiedComplete,
}: {
  src: string;
  title: string;
  preventSkipAhead?: boolean;
  initialWatchedRanges?: TimeRange[];
  initialResumeTime?: number;
  onWatchProgress?: (snapshot: MediaWatchSnapshot) => void;
  onVerifiedComplete?: (snapshot: MediaWatchSnapshot) => void;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const { resolvedUrl, loading: resolvingAudio, error: audioAuthError } = useAuthorizedPrivateMediaUrl(src);
  const serverNum = useMemo(() => detectSourceServerNumber(resolvedUrl, src), [resolvedUrl, src]);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [skipNotice, setSkipNotice] = useState(false);

  const watchedRangesRef = useRef<TimeRange[]>(initialWatchedRanges ? [...initialWatchedRanges] : []);
  const lastTrackedTimeRef = useRef<number | null>(null);
  const lastTrackedWallRef = useRef<number>(0);
  const lastEmitRef = useRef<number>(0);
  const verifiedFiredRef = useRef<boolean>(false);
  const resumedOnceRef = useRef<boolean>(false);
  const skipTimerRef = useRef<number | null>(null);
  const durRef = useRef<number>(0);
  const posRef = useRef<number>(0);
  const onWatchProgressRef = useRef(onWatchProgress);
  onWatchProgressRef.current = onWatchProgress;
  const onVerifiedCompleteRef = useRef(onVerifiedComplete);
  onVerifiedCompleteRef.current = onVerifiedComplete;

  const fmt = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const flashSkip = () => {
    setSkipNotice(true);
    if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
    skipTimerRef.current = window.setTimeout(() => setSkipNotice(false), 1800);
  };

  const buildSnap = (dur: number, pos: number): MediaWatchSnapshot => {
    const safeRanges = dur > 0 ? clampTimeRangesToDuration(watchedRangesRef.current, dur) : watchedRangesRef.current;
    const ratio = computeWatchedRatio(safeRanges, dur);
    return {
      watchedRatio: ratio,
      watchedSeconds: ratio * dur,
      duration: dur,
      currentTime: pos,
      ranges: safeRanges,
    };
  };

  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
    setSkipNotice(false);
    watchedRangesRef.current = initialWatchedRanges ? [...initialWatchedRanges] : [];
    lastTrackedTimeRef.current = null;
    lastTrackedWallRef.current = 0;
    lastEmitRef.current = 0;
    verifiedFiredRef.current = false;
    resumedOnceRef.current = false;
    durRef.current = 0;
    posRef.current = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, resolvedUrl]);

  useEffect(() => {
    return () => {
      if (skipTimerRef.current !== null) window.clearTimeout(skipTimerRef.current);
      if (durRef.current > 0 && onWatchProgressRef.current) {
        onWatchProgressRef.current(buildSnap(durRef.current, posRef.current));
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed]);

  const toggle = async () => {
    const el = audioRef.current;
    if (!el || !resolvedUrl) return;
    if (el.paused) {
      await el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const seekToClamped = (nextVal: number) => {
    const el = audioRef.current;
    const maxDur = el?.duration || duration;
    if (!el || !maxDur) return;
    let clamped = Math.max(0, Math.min(maxDur, nextVal));
    if (preventSkipAhead) {
      const cap = Math.min(maxDur, getMaxWatchedEnd(watchedRangesRef.current) + SEEK_AHEAD_TOLERANCE_SEC);
      if (clamped > cap + 0.25) {
        clamped = cap;
        flashSkip();
      }
    }
    el.currentTime = clamped;
    lastTrackedTimeRef.current = clamped;
    lastTrackedWallRef.current = performance.now();
    posRef.current = clamped;
    setCurrent(clamped);
  };

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="no-media-save min-w-0 overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-4 sm:p-5"
    >
      <audio
        ref={audioRef}
        src={resolvedUrl || undefined}
        preload="metadata"
        controlsList="nodownload noplaybackrate"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const dur = el.duration || 0;
          setDuration(dur);
          durRef.current = dur;
          el.playbackRate = speed;
          if (dur > 0) {
            watchedRangesRef.current = clampTimeRangesToDuration(watchedRangesRef.current, dur);
          }
          if (!resumedOnceRef.current && initialResumeTime > 1 && dur > 0 && initialResumeTime < dur - 2) {
            resumedOnceRef.current = true;
            const safeResume = preventSkipAhead
              ? Math.min(initialResumeTime, getMaxWatchedEnd(watchedRangesRef.current) || initialResumeTime)
              : initialResumeTime;
            if (safeResume > 1) {
              el.currentTime = safeResume;
              setCurrent(safeResume);
              posRef.current = safeResume;
              lastTrackedTimeRef.current = safeResume;
              lastTrackedWallRef.current = performance.now();
            }
          }
        }}
        onSeeking={(e) => {
          const el = e.currentTarget;
          const dur = el.duration || duration;
          if (preventSkipAhead && dur > 0) {
            const cap = Math.min(dur, getMaxWatchedEnd(watchedRangesRef.current) + SEEK_AHEAD_TOLERANCE_SEC);
            if (el.currentTime > cap + 1.5) {
              el.currentTime = getMaxWatchedEnd(watchedRangesRef.current);
              flashSkip();
            }
          }
          lastTrackedTimeRef.current = el.currentTime;
          lastTrackedWallRef.current = performance.now();
        }}
        onSeeked={(e) => {
          lastTrackedTimeRef.current = e.currentTarget.currentTime;
          lastTrackedWallRef.current = performance.now();
          posRef.current = e.currentTarget.currentTime;
        }}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          const curr = el.currentTime || 0;
          const dur = el.duration || durRef.current;
          setCurrent(curr);
          posRef.current = curr;
          if (dur > 0) durRef.current = dur;

          const now = performance.now();
          const prev = lastTrackedTimeRef.current;
          const prevWall = lastTrackedWallRef.current;
          if (!el.seeking && !el.paused && prev !== null && prevWall > 0 && dur > 0) {
            const delta = curr - prev;
            const wallDelta = Math.max(0.05, (now - prevWall) / 1000);
            const maxLegit = Math.max(1.5, wallDelta * (el.playbackRate || 1) * 1.6);
            if (preventSkipAhead && delta > maxLegit && curr > getMaxWatchedEnd(watchedRangesRef.current) + SEEK_AHEAD_TOLERANCE_SEC + 1.5) {
              el.currentTime = getMaxWatchedEnd(watchedRangesRef.current);
              lastTrackedTimeRef.current = el.currentTime;
              lastTrackedWallRef.current = now;
              flashSkip();
              return;
            }
            if (delta > 0 && delta <= maxLegit) {
              watchedRangesRef.current = mergeTimeRanges([...watchedRangesRef.current, [prev, curr]]);
              const snap = buildSnap(dur, curr);
              if (now - lastEmitRef.current >= 850) {
                lastEmitRef.current = now;
                onWatchProgressRef.current?.(snap);
              }
              if (!verifiedFiredRef.current && snap.watchedRatio >= MEDIA_COMPLETION_RATIO && curr >= dur - 1.5) {
                verifiedFiredRef.current = true;
                onWatchProgressRef.current?.(snap);
                onVerifiedCompleteRef.current?.(snap);
              }
            }
          }
          lastTrackedTimeRef.current = curr;
          lastTrackedWallRef.current = now;
        }}
        onPlay={() => {
          setPlaying(true);
          lastTrackedTimeRef.current = audioRef.current?.currentTime ?? 0;
          lastTrackedWallRef.current = performance.now();
        }}
        onPause={() => {
          setPlaying(false);
          lastTrackedTimeRef.current = null;
          if (durRef.current > 0) {
            onWatchProgressRef.current?.(buildSnap(durRef.current, posRef.current));
          }
        }}
        onEnded={() => {
          const el = audioRef.current;
          const dur = el?.duration || durRef.current;
          const prev = lastTrackedTimeRef.current;
          if (dur > 0 && prev !== null && dur - prev > 0 && dur - prev <= 3) {
            watchedRangesRef.current = mergeTimeRanges([...watchedRangesRef.current, [prev, dur]]);
          }
          setPlaying(false);
          lastTrackedTimeRef.current = null;
          if (dur > 0) {
            const snap = buildSnap(dur, dur);
            onWatchProgressRef.current?.(snap);
            if (!verifiedFiredRef.current && snap.watchedRatio >= MEDIA_COMPLETION_RATIO) {
              verifiedFiredRef.current = true;
              onVerifiedCompleteRef.current?.(snap);
            }
          }
        }}
      />

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Headphones className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
          <p className="truncate text-sm font-semibold text-[var(--text-espresso)]">{title}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {serverNum && (
            <span
              aria-hidden="true"
              className="font-mono-tabular select-none text-[9px] font-medium leading-none text-[var(--text-muted)] opacity-60"
            >
              {serverNum}
            </span>
          )}
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
            In-App Audio
          </span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={playing ? 'Pause audio' : 'Play audio'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
        >
          {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => seekToClamped((audioRef.current?.currentTime || 0) - 10)}
          aria-label="Back 10 seconds"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => seekToClamped((audioRef.current?.currentTime || 0) + 10)}
          aria-label="Forward 10 seconds"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
        >
          <RotateCw className="h-4 w-4" />
        </button>

        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.1}
          value={Math.min(current, duration > 0 ? duration : 1)}
          onChange={(e) => seekToClamped(Number(e.target.value))}
          aria-label="Audio seek timeline"
          className="min-w-[120px] flex-1 cursor-pointer accent-[#00D68F]"
        />

        <span className="font-mono-tabular text-xs text-[var(--text-umber)]">
          {fmt(current)} / {fmt(duration)}
        </span>

        <button
          type="button"
          onClick={() => {
            const rates = [1, 1.25, 1.5, 1.75, 2, 0.75];
            const idx = rates.indexOf(speed);
            setSpeed(rates[(idx + 1) % rates.length]);
          }}
          className="inline-flex h-10 shrink-0 items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
        >
          <Gauge className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
          <span className="font-mono-tabular">{speed}x</span>
        </button>
      </div>
      {skipNotice && (
        <p className="mt-2.5 text-xs font-medium text-[var(--brand-pine)]">
          Listen to full lesson to skip ahead.
        </p>
      )}
      {resolvingAudio && (
        <p className="mt-2.5 text-xs text-[var(--text-muted)]">Authorizing private audio stream...</p>
      )}
      {audioAuthError && (
        <p className="mt-2.5 text-xs text-[var(--lg-danger-text)]">{audioAuthError}</p>
      )}
    </div>
  );
}

function ProtectedCourseImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const { resolvedUrl, loading, error } = useAuthorizedPrivateMediaUrl(src);
  const serverNum = useMemo(() => detectSourceServerNumber(resolvedUrl, src), [resolvedUrl, src]);
  if (loading) {
    return (
      <div className="flex h-52 items-center justify-center bg-[var(--lg-surface-subtle)] text-xs text-[var(--text-muted)]">
        Authorizing protected image...
      </div>
    );
  }
  if (error || !resolvedUrl) {
    return (
      <div className="flex h-52 items-center justify-center bg-[var(--lg-surface-subtle)] px-4 text-center text-xs text-[var(--lg-danger-text)]">
        {error || 'Unable to load image.'}
      </div>
    );
  }
  return (
    <div className="relative">
      <img
        src={resolvedUrl}
        alt={alt}
        draggable={false}
        referrerPolicy="no-referrer"
        onContextMenu={(e) => e.preventDefault()}
        className={className}
      />
      {serverNum && (
        <span
          aria-hidden="true"
          className="font-mono-tabular pointer-events-none absolute right-2 top-1.5 z-10 select-none text-[9px] font-medium leading-none text-white/40"
        >
          {serverNum}
        </span>
      )}
    </div>
  );
}

function ProtectedDocumentStage({ mediaUrl, filename, title }: { mediaUrl: string; filename: string; title: string }) {
  const isPlainText = /\.(txt|md|csv|json)(\?|#|$)/i.test(`${filename} ${mediaUrl}`);
  const isPdf = /\.pdf(\?|#|$)/i.test(`${filename} ${mediaUrl}`);
  const {
    resolvedUrl: authorizedUrl,
    loading: authorizingDoc,
    error: docAuthError,
    isPrivateRef,
  } = useAuthorizedPrivateMediaUrl(mediaUrl, {
    preferStream: isPdf || isPlainText,
  });

  const inlineUrl = useMemo(() => {
    if (!authorizedUrl) return '';
    return isPrivateRef ? authorizedUrl : resolveInlineMediaUrl(authorizedUrl);
  }, [authorizedUrl, isPrivateRef]);

  const isLocalOrProxy =
    inlineUrl.includes('/api/storage/inline') ||
    inlineUrl.includes('/api/storage/asset/') ||
    inlineUrl.startsWith('blob:') ||
    inlineUrl.startsWith('data:');

  const viewerSrc = useMemo(() => {
    if (!inlineUrl) return '';
    if (isLocalOrProxy) {
      return isPdf ? `${inlineUrl}#toolbar=0&navpanes=0&scrollbar=1` : inlineUrl;
    }
    return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(inlineUrl)}`;
  }, [inlineUrl, isLocalOrProxy, isPdf]);

  const serverNum = useMemo(
    () => detectSourceServerNumber(authorizedUrl, mediaUrl),
    [authorizedUrl, mediaUrl]
  );

  if (!mediaUrl) return null;

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="no-media-save overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
          <span className="truncate text-xs font-semibold text-[var(--text-espresso)]">
            {filename || title}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {serverNum && (
            <span
              aria-hidden="true"
              className="font-mono-tabular select-none text-[9px] font-medium leading-none text-[var(--text-muted)] opacity-60"
            >
              {serverNum}
            </span>
          )}
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
            In-Site Reader
          </span>
        </div>
      </div>

      {authorizingDoc ? (
        <div className="flex h-[240px] items-center justify-center bg-[var(--lg-surface-subtle)] text-xs text-[var(--text-umber)]">
          Authorizing protected document...
        </div>
      ) : docAuthError ? (
        <div className="p-4 text-xs text-[var(--lg-danger-text)]">{docAuthError}</div>
      ) : isPlainText && !isLocalOrProxy ? (
        <div className="p-4 text-xs text-[var(--text-umber)]">
          Read the complete structured guide in the Study Notes section below.
        </div>
      ) : (
        <div className="relative h-[52vh] max-h-[460px] min-h-[280px] w-full bg-[var(--lg-surface-subtle)]">
          <iframe
            title={`In-website lesson document: ${title}`}
            src={viewerSrc}
            sandbox="allow-scripts allow-same-origin allow-forms"
            className="h-full w-full border-0"
          />
        </div>
      )}
    </div>
  );
}

export function CourseClassroomModal({
  course,
  isEnrolled,
  isOwner,
  isAdmin,
  isPlatformOwner = false,
  isDemo,
  userId,
  studentName,
  viewerLabel,
  walletBalance,
  lessonsSource = 'courses',
  previewBanner,
  onClose,
  onEnroll,
  onManage,
  onOpenAuth,
  onReport,
}: {
  course: Course;
  isEnrolled: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  isPlatformOwner?: boolean;
  isDemo: boolean;
  userId?: string | null;
  studentName?: string;
  viewerLabel?: string;
  walletBalance: number;
  lessonsSource?: 'courses' | 'courseChangeRequests';
  previewBanner?: string;
  onClose: () => void;
  onEnroll: () => void;
  onManage: () => void;
  onOpenAuth?: () => void;
  onReport: (reason: string, details: string) => Promise<void>;
}) {
  const canInspectCourseId = Boolean(isAdmin || isPlatformOwner);
  const [fetchedLessons, setFetchedLessons] = useState<CourseLesson[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(true);
  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [selectedAsset, setSelectedAsset] = useState<LessonAsset | null>(null);
  const [mobilePane, setMobilePane] = useState<'lesson' | 'curriculum'>('lesson');

  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');

  // Completion & Certificate Tracking
  const [courseProgress, setCourseProgress] = useState<CourseProgress | null>(null);
  const [certEnabled, setCertEnabled] = useState(true);
  const [earnedCert, setEarnedCert] = useState<Certificate | null>(null);
  const [certPreviewOpen, setCertPreviewOpen] = useState(false);
  const [savingCompletion, setSavingCompletion] = useState(false);
  const [downloadingCertPdf, setDownloadingCertPdf] = useState(false);

  const { showToast } = useToast();
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [deletingLesson, setDeletingLesson] = useState<CourseLesson | null>(null);
  const [busyDeleteLesson, setBusyDeleteLesson] = useState(false);
  const [isFollowingCreator, setIsFollowingCreator] = useState(false);

  useEffect(() => {
    let active = true;
    if (!userId || isDemo || isOwner || !course.creatorId) {
      setIsFollowingCreator(false);
      return;
    }
    listMyFollowingCreatorIds(userId).then((set) => {
      if (active) setIsFollowingCreator(set.has(course.creatorId));
    });
    return () => {
      active = false;
    };
  }, [userId, isDemo, isOwner, course.creatorId]);

  useBodyScrollLock(true, onClose);

  useEffect(() => {
    setSelectedAsset(null);
  }, [activeLessonIndex]);

  const { cleanDescription, approvedByFromDesc } = useMemo(
    () => parseCourseMetaFromDescription(course.description),
    [course.description]
  );

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedText(text);
      showToast(`Copied ${label}: ${text}`, 'info');
      setTimeout(() => setCopiedText(null), 2000);
    } catch {
      showToast(`${label}: ${text}`, 'info');
    }
  };

  const handleDeleteLesson = async () => {
    if (!deletingLesson) return;
    setBusyDeleteLesson(true);
    try {
      await deleteSingleCourseLesson(course.id, deletingLesson.id, lessonsSource);
      setFetchedLessons((prev) => prev.filter((l) => l.id !== deletingLesson.id));
      showToast(`Lesson "${deletingLesson.title}" deleted.`, 'success');
      setDeletingLesson(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete lesson.', 'error');
    } finally {
      setBusyDeleteLesson(false);
    }
  };

  const isStrictOwner = userId
    ? Boolean(isOwner && course.creatorId && userId === course.creatorId)
    : Boolean(isOwner && course.creatorId);
  const canAccessAll = Boolean(
    isStrictOwner ||
      isAdmin ||
      isPlatformOwner ||
      isEnrolled ||
      (course.status === 'approved' && Number(course.price) === 0)
  );

  useEffect(() => {
    let active = true;
    setActiveLessonIndex(0);
    setMobilePane('lesson');
    if (isEmbeddedCourseId(course.id)) {
      setFetchedLessons(EMBEDDED_COURSE_LESSONS[course.id] || []);
      setLoadingLessons(false);
      return;
    }
    setLoadingLessons(true);
    listCourseLessons(course.id, canAccessAll, lessonsSource, isOwner ? course.creatorId : undefined)
      .then((rows) => {
        if (active) setFetchedLessons(rows);
      })
      .finally(() => {
        if (active) setLoadingLessons(false);
      });
    return () => {
      active = false;
    };
  }, [course.id, course.creatorId, canAccessAll, isOwner, lessonsSource]);

  const lessons = useMemo(
    () => buildCurriculumEntries(course, fetchedLessons, canAccessAll),
    [course, fetchedLessons, canAccessAll]
  );

  const safeIndex = Math.min(activeLessonIndex, Math.max(0, lessons.length - 1));
  const activeLesson = lessons[safeIndex];
  const isActiveLessonUnlocked =
    Boolean(activeLesson) &&
    !activeLesson.lockedPlaceholder &&
    (canAccessAll || activeLesson.isFreePreview);

  const canTrackCompletion = Boolean(
    userId && !isDemo && canAccessAll && !previewBanner && course.status === 'approved'
  );

  useEffect(() => {
    let active = true;
    setCourseProgress(null);
    setEarnedCert(null);
    setCertEnabled(true);

    getCourseCertificateSetting(course.id)
      .then((setting) => {
        if (!active) return;
        setCertEnabled(setting ? setting.certificateEnabled !== false : true);
      })
      .catch(() => {});

    if (!userId || isDemo || !canAccessAll || previewBanner || course.status !== 'approved') {
      return () => {
        active = false;
      };
    }

    getCourseProgress(course.id, userId)
      .then(async (prog) => {
        if (!active) return;
        setCourseProgress(prog);
        if (prog?.certificateId) {
          const cert = await getCertificateById(prog.certificateId).catch(() => null);
          if (active && cert) setEarnedCert(cert);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [course.id, course.status, userId, isDemo, canAccessAll, previewBanner]);

  const activeStageInfo = useMemo(() => {
    if (!activeLesson || !isActiveLessonUnlocked) {
      return { stageMediaUrl: '', stageFilename: '', stageType: 'article' as LessonContentType };
    }
    const stageMediaUrl = (activeLesson.mediaUrl || '').trim();
    const stageFilename = (activeLesson.filename || '').trim();
    if (!stageMediaUrl) {
      return { stageMediaUrl: '', stageFilename: '', stageType: 'article' as LessonContentType };
    }
    const explicitKind = detectExplicitMediaKind(stageFilename, stageMediaUrl);
    if (explicitKind) {
      return { stageMediaUrl, stageFilename, stageType: explicitKind };
    }
    // Only trust declared video/audio type when the URL is a real stream/http/blob source
    const isLikelyStreamUrl =
      /^https?:\/\//i.test(stageMediaUrl) ||
      /^\/api\//i.test(stageMediaUrl) ||
      /^blob:/i.test(stageMediaUrl);
    if (!isLikelyStreamUrl) {
      return { stageMediaUrl: '', stageFilename: '', stageType: 'article' as LessonContentType };
    }
    const stageType: LessonContentType =
      activeLesson.contentType === 'video' ||
      activeLesson.contentType === 'audio' ||
      activeLesson.contentType === 'image' ||
      activeLesson.contentType === 'document'
        ? activeLesson.contentType
        : 'article';
    return { stageMediaUrl, stageFilename, stageType };
  }, [activeLesson, isActiveLessonUnlocked]);

  const completedSet = useMemo(
    () => new Set(courseProgress?.completedLessonIds || []),
    [courseProgress?.completedLessonIds]
  );
  const completedCount = lessons.filter((l) => completedSet.has(l.id)).length;
  const totalLessonsCount = Math.max(1, lessons.length);
  const completionPct = Math.min(100, Math.round((completedCount / totalLessonsCount) * 100));
  const isCourseCompleted = Boolean(courseProgress?.completed) || completedCount >= totalLessonsCount;
  const isActiveLessonCompleted = Boolean(activeLesson && completedSet.has(activeLesson.id));

  // Per-lesson verified watch & active reading progress state (persisted in localStorage)
  const [lessonWatchMap, setLessonWatchMap] = useState<Record<string, SavedLessonWatchState>>({});
  const [tabVisible, setTabVisible] = useState(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );
  const completingLessonIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!userId || isDemo || lessons.length === 0) return;
    const nextMap: Record<string, SavedLessonWatchState> = {};
    for (const lesson of lessons) {
      nextMap[lesson.id] = loadLessonWatchState(userId, course.id, lesson.id);
    }
    setLessonWatchMap(nextMap);
  }, [userId, isDemo, course.id, lessons]);

  const handleVerifiedLessonComplete = async (lesson: CourseLesson) => {
    if (!userId || isDemo || !canTrackCompletion) return;
    if (completedSet.has(lesson.id) || completingLessonIdsRef.current.has(lesson.id)) return;
    completingLessonIdsRef.current.add(lesson.id);
    setSavingCompletion(true);
    try {
      const result = await markLessonCompletedAndMaybeIssueCertificate({
        course,
        userId,
        studentName: studentName || viewerLabel || 'SkillSwap Learner',
        lessonId: lesson.id,
        totalLessons: totalLessonsCount,
        markCompleted: true,
      });
      setCourseProgress(result.progress);
      setCertEnabled(result.certificateEnabled);
      if (result.certificate) {
        setEarnedCert(result.certificate);
      }
      if (result.newlyIssued && result.certificate) {
        showToast(
          `Course completed! Certificate ${result.certificate.certificateCode} has been issued.`,
          'success'
        );
      } else if (result.progress.completed && !result.certificateEnabled) {
        showToast('Course completed! (Certificates are currently disabled for this course.)', 'success');
      } else {
        showToast(`Lesson ${lesson.order} completed.`, 'success');
      }
    } catch (err) {
      completingLessonIdsRef.current.delete(lesson.id);
      showToast(err instanceof Error ? err.message : 'Unable to save lesson progress.', 'error');
    } finally {
      setSavingCompletion(false);
    }
  };

  const handleMediaWatchProgress = (lessonId: string, snapshot: MediaWatchSnapshot) => {
    if (!userId || isDemo) return;
    setLessonWatchMap((prev) => {
      const prevState = prev[lessonId] || {
        ranges: [],
        duration: 0,
        lastPosition: 0,
        readingSeconds: 0,
        updatedAt: 0,
      };
      const merged: SavedLessonWatchState = {
        ...prevState,
        ranges: snapshot.ranges,
        duration: snapshot.duration,
        lastPosition: snapshot.currentTime,
        updatedAt: Date.now(),
      };
      saveLessonWatchState(userId, course.id, lessonId, merged);
      return { ...prev, [lessonId]: merged };
    });
  };

  const activeWatchState = activeLesson ? lessonWatchMap[activeLesson.id] : undefined;
  const initialActiveWatch = useMemo(
    () =>
      userId && !isDemo && activeLesson
        ? loadLessonWatchState(userId, course.id, activeLesson.id)
        : undefined,
    [userId, isDemo, course.id, activeLesson?.id]
  );
  const isMediaLesson =
    Boolean(activeStageInfo.stageMediaUrl) &&
    (activeStageInfo.stageType === 'video' || activeStageInfo.stageType === 'audio');

  const requiredReadingSeconds = useMemo(() => {
    if (!activeLesson || isMediaLesson) return 0;
    const type =
      activeStageInfo.stageType === 'document' || activeStageInfo.stageType === 'image'
        ? activeStageInfo.stageType
        : 'article';
    return computeRequiredReadingSeconds(type, activeLesson.notes || cleanDescription || '');
  }, [activeLesson, isMediaLesson, activeStageInfo.stageType, cleanDescription]);

  const activeReadingSeconds = activeWatchState?.readingSeconds || 0;
  const readingRemainingSeconds = Math.max(0, Math.ceil(requiredReadingSeconds - activeReadingSeconds));

  const activeMediaWatchedPct = useMemo(() => {
    if (!activeWatchState || activeWatchState.duration <= 0) return 0;
    return Math.min(100, Math.round(computeWatchedRatio(activeWatchState.ranges, activeWatchState.duration) * 100));
  }, [activeWatchState]);

  // Active reading timer for non-video/non-audio lessons (only ticks while tab is visible)
  useEffect(() => {
    if (
      !canTrackCompletion ||
      !activeLesson ||
      !isActiveLessonUnlocked ||
      isActiveLessonCompleted ||
      isMediaLesson ||
      requiredReadingSeconds <= 0 ||
      loadingLessons ||
      !tabVisible ||
      !userId ||
      isDemo
    ) {
      return;
    }

    const lesson = activeLesson;
    const timer = window.setInterval(() => {
      setLessonWatchMap((prev) => {
        const cur = prev[lesson.id] || {
          ranges: [],
          duration: 0,
          lastPosition: 0,
          readingSeconds: 0,
          updatedAt: 0,
        };
        const nextSec = Math.min(requiredReadingSeconds, cur.readingSeconds + 1);
        const updated: SavedLessonWatchState = {
          ...cur,
          readingSeconds: nextSec,
          updatedAt: Date.now(),
        };
        saveLessonWatchState(userId, course.id, lesson.id, updated);
        if (nextSec >= requiredReadingSeconds && !completedSet.has(lesson.id)) {
          queueMicrotask(() => {
            void handleVerifiedLessonComplete(lesson);
          });
        }
        return { ...prev, [lesson.id]: updated };
      });
    }, 1000);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    canTrackCompletion,
    activeLesson?.id,
    isActiveLessonUnlocked,
    isActiveLessonCompleted,
    isMediaLesson,
    requiredReadingSeconds,
    loadingLessons,
    tabVisible,
    userId,
    isDemo,
    course.id,
  ]);

  const handleClaimDelayedCertificate = async () => {
    if (!userId || isDemo || savingCompletion) return;
    setSavingCompletion(true);
    try {
      const cert = await claimCompletedCourseCertificate({
        course,
        userId,
        studentName: studentName || viewerLabel || 'SkillSwap Learner',
      });
      if (cert) {
        setEarnedCert(cert);
        setCourseProgress((prev) => (prev ? { ...prev, certificateId: cert.certificateCode } : prev));
        showToast(`Certificate ${cert.certificateCode} generated!`, 'success');
      } else {
        showToast('Certificates are disabled for this course right now.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not issue certificate.', 'error');
    } finally {
      setSavingCompletion(false);
    }
  };

  const handleDownloadCertificate = async () => {
    if (!earnedCert) return;
    setDownloadingCertPdf(true);
    try {
      await downloadCertificatePdf(earnedCert);
      showToast('Certificate PDF downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate PDF.', 'error');
    } finally {
      setDownloadingCertPdf(false);
    }
  };

  const handleOpenVerifyFromModal = (code: string) => {
    setCertPreviewOpen(false);
    onClose();
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', `/verify/${encodeURIComponent(code)}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Course classroom: ${course.title}`}
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-frame max-w-6xl rounded-[24px]"
      >
        {/* Clean Editorial Header */}
        <header className="shrink-0 border-b border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-4 sm:px-7 sm:py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-[var(--text-muted)]">
                <span>{course.category}</span>
                <span aria-hidden="true"> · </span>
                <span>{course.level}</span>
                <span aria-hidden="true"> · </span>
                <span className="font-mono-tabular">
                  {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'}
                </span>
                <span aria-hidden="true" className="hidden sm:inline"> · </span>
                <span className="font-mono-tabular hidden sm:inline">
                  {course.uniqueViewsCount} views
                </span>
              </p>
              <h2 className="mt-1 break-words font-serif-display text-xl font-semibold leading-tight tracking-tight text-[var(--text-espresso)] sm:text-2xl">
                {course.title}
              </h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-umber)]">
                <span>By {course.creatorName}</span>
                {!isOwner && !isEmbeddedCourseId(course.id) && (
                  <FollowCreatorButton
                    creatorId={course.creatorId}
                    creatorName={course.creatorName}
                    userId={userId}
                    userName={studentName}
                    isDemo={isDemo}
                    isFollowing={isFollowingCreator}
                    onToggle={setIsFollowingCreator}
                    onOpenAuth={onOpenAuth}
                    compact
                  />
                )}
                {canInspectCourseId && (
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(course.id, 'Course ID')}
                      title={`Course ID: ${course.id} (click to copy)`}
                      className="font-mono-tabular inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[var(--brand-pine)] hover:bg-[var(--lg-surface-hover)] transition-colors"
                    >
                      {copiedText === course.id ? (
                        <Check className="h-3 w-3 text-[var(--brand-mint-ink)]" />
                      ) : (
                        <Copy className="h-3 w-3 text-[var(--text-muted)]" />
                      )}
                      <span>ID</span>
                    </button>
                  </span>
                )}
                {approvedByFromDesc && (
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                    <span className="text-[var(--lg-success-text)]">Verified by {approvedByFromDesc}</span>
                  </span>
                )}
                {canAccessAll && (
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                    <span className="font-medium text-[var(--brand-mint-ink)]">Unlocked</span>
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close course classroom"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Mobile Lesson / Curriculum Underline Switcher */}
          <div className="mt-3.5 -mb-4 flex items-center gap-6 border-t border-[var(--lg-border)] pt-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobilePane('lesson')}
              className={`relative whitespace-nowrap pb-2.5 text-xs font-semibold transition-colors ${
                mobilePane === 'lesson'
                  ? 'text-[var(--text-espresso)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
              }`}
            >
              Current Lesson
              {mobilePane === 'lesson' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('curriculum')}
              className={`relative whitespace-nowrap pb-2.5 text-xs font-semibold transition-colors ${
                mobilePane === 'curriculum'
                  ? 'text-[var(--text-espresso)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
              }`}
            >
              Curriculum ({canTrackCompletion ? `${completedCount}/${lessons.length}` : lessons.length})
              {mobilePane === 'curriculum' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Two-Zone Classroom Body */}
        <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-7 sm:py-6">
          {(previewBanner || course.status !== 'approved') && (
            <div className="mb-5 space-y-2.5">
              {previewBanner && (
                <div className="rounded-2xl border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] px-4 py-3 text-xs text-[var(--text-espresso)]">
                  <p className="font-semibold text-[var(--brand-pine)]">Staged Change Preview</p>
                  <p className="mt-0.5 text-[var(--text-umber)]">{previewBanner}</p>
                </div>
              )}

              {course.status !== 'approved' && (
                <div className="rounded-2xl border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] px-4 py-3 text-xs text-[var(--text-espresso)]">
                  <p className="font-semibold capitalize text-[var(--brand-pine)]">
                    Status: {course.status === 'pending' ? 'Pending Admin & Owner Approval' : course.status}
                  </p>
                  <p className="mt-0.5 text-[var(--text-umber)]">
                    {course.status === 'pending'
                      ? 'This course is in the approval queue. Others cannot view or enroll until approved.'
                      : course.status === 'draft'
                      ? 'Saved as a private draft. Submit it to send an approval request.'
                      : 'This course is currently not live in the marketplace.'}
                  </p>
                </div>
              )}
            </div>
          )}

          <div className="grid min-w-0 grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.65fr)_minmax(280px,0.9fr)] lg:gap-10">
            {/* LEFT: Active Lesson Stage */}
            <div className={`${mobilePane === 'curriculum' ? 'hidden lg:block' : 'block'} min-w-0 space-y-6`}>
              {loadingLessons ? (
                <div className="aspect-video w-full animate-pulse rounded-2xl bg-[var(--lg-surface-subtle)]" />
              ) : activeLesson ? (
                <>
                  {/* Lesson Title & Controls Row */}
                  <div className="flex flex-col gap-3.5 border-b border-[var(--lg-border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--brand-pine)]">
                          Lesson {activeLesson.order} of {lessons.length}
                        </span>
                        {activeLesson.durationLabel && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span>{activeLesson.durationLabel}</span>
                          </>
                        )}
                        {activeLesson.isFreePreview && !canAccessAll && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-medium text-[var(--brand-mint-ink)]">Free Preview</span>
                          </>
                        )}
                      </p>
                      <h3 className="mt-1 break-words font-serif-display text-lg font-semibold leading-snug text-[var(--text-espresso)] sm:text-xl">
                        {activeLesson.title}
                      </h3>
                      {!activeLesson.lockedPlaceholder && (isAdmin || isOwner) && !isEmbeddedCourseId(course.id) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setDeletingLesson(activeLesson)}
                            className="inline-flex items-center gap-1 font-medium text-[var(--lg-danger-text)] hover:underline"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Delete lesson</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {canTrackCompletion && isActiveLessonUnlocked && (
                        isActiveLessonCompleted ? (
                          <span className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-success-text)]">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Completed</span>
                          </span>
                        ) : savingCompletion ? (
                          <span className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-1.5 text-xs font-medium text-[var(--text-umber)]">
                            <span>Saving...</span>
                          </span>
                        ) : isMediaLesson ? (
                          <span
                            title={`Watch at least ${Math.round(MEDIA_COMPLETION_RATIO * 100)}% of this ${activeStageInfo.stageType} to complete`}
                            className="font-mono-tabular inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-1.5 text-xs font-medium text-[var(--text-umber)]"
                          >
                            <Circle className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                            <span>
                              {activeMediaWatchedPct}% {activeStageInfo.stageType === 'audio' ? 'listened' : 'watched'}
                            </span>
                          </span>
                        ) : (
                          <span className="font-mono-tabular inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-1.5 text-xs font-medium text-[var(--text-umber)]">
                            <Circle className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                            <span>
                              {!tabVisible
                                ? 'Paused · return to tab'
                                : `Reading · ${readingRemainingSeconds}s left`}
                            </span>
                          </span>
                        )
                      )}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={safeIndex <= 0}
                          onClick={() => setActiveLessonIndex((i) => Math.max(0, i - 1))}
                          aria-label="Previous lesson"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-35"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={safeIndex >= lessons.length - 1}
                          onClick={() => setActiveLessonIndex((i) => Math.min(lessons.length - 1, i + 1))}
                          aria-label="Next lesson"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-35"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Certificate Ready Callout */}
                  {canTrackCompletion && earnedCert && (
                    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] p-4 sm:flex-row sm:items-center">
                      <div className="flex items-start gap-2.5">
                        <Award className="mt-0.5 h-5 w-5 shrink-0 text-[var(--lg-success-text)]" />
                        <div>
                          <p className="text-xs font-semibold text-[var(--text-espresso)]">
                            Course completed · Certificate ready ({earnedCert.certificateCode})
                          </p>
                          <p className="mt-0.5 text-xs text-[var(--text-umber)]">
                            Issued to {earnedCert.studentName} on {earnedCert.completionDate}.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCertPreviewOpen(true)}
                          className="min-h-[38px] rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          disabled={downloadingCertPdf}
                          onClick={() => void handleDownloadCertificate()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {downloadingCertPdf ? 'PDF...' : 'Download PDF'}
                        </button>
                      </div>
                    </div>
                  )}

                  {canTrackCompletion && isCourseCompleted && !earnedCert && certEnabled && (
                    <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] p-4 sm:flex-row sm:items-center">
                      <div className="flex items-center gap-2 text-xs text-[var(--lg-success-text)]">
                        <Award className="h-4 w-4 shrink-0" />
                        <span className="font-semibold">All lessons completed — claim your certificate.</span>
                      </div>
                      <button
                        type="button"
                        disabled={savingCompletion}
                        onClick={() => void handleClaimDelayedCertificate()}
                        className="min-h-[40px] shrink-0 rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                      >
                        {savingCompletion ? 'Issuing...' : 'Generate certificate'}
                      </button>
                    </div>
                  )}

                  {/* Active Lesson Media Stage */}
                  {!isActiveLessonUnlocked ? (
                    <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-6 text-center sm:p-8">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--brand-pine)]">
                        <Lock className="h-5 w-5" />
                      </div>
                      <h4 className="mt-4 font-serif-display text-xl font-semibold text-[var(--text-espresso)]">
                        Lesson {activeLesson.order} is locked
                      </h4>
                      <p className="mt-1.5 max-w-md text-sm text-[var(--text-umber)]">
                        Enroll in this course to stream Lesson {activeLesson.order} and all materials inside SkillSwap.
                      </p>
                      {course.status === 'approved' && (
                        <button
                          type="button"
                          onClick={onEnroll}
                          disabled={isDemo && course.price > 0}
                          className="mt-5 min-h-[44px] rounded-full bg-[var(--lg-cta-bg)] px-6 py-2.5 text-sm font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                        >
                          {isDemo && course.price > 0
                            ? 'Sign in to buy'
                            : course.price === 0
                            ? 'Enroll free to unlock'
                            : `Buy course for ${course.price} SC`}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="min-w-0 space-y-5">
                      {selectedAsset ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] px-4 py-2.5 text-xs">
                            <div className="flex min-w-0 items-center gap-2">
                              <Paperclip className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
                              <span className="truncate font-semibold text-[var(--text-espresso)]">
                                {selectedAsset.name}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedAsset(null)}
                              className="shrink-0 rounded-full bg-[var(--lg-cta-bg)] px-3.5 py-1.5 text-[11px] font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                            >
                              Back to lesson
                            </button>
                          </div>

                          {(() => {
                            const assetKind =
                              detectExplicitMediaKind(selectedAsset.name, selectedAsset.url) ||
                              selectedAsset.type;
                            if (assetKind === 'video') {
                              return (
                                <ProtectedVideoPlayer
                                  src={selectedAsset.url}
                                  poster={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                                  title={`${activeLesson.title} — ${selectedAsset.name}`}
                                  viewerLabel={viewerLabel}
                                />
                              );
                            }
                            if (assetKind === 'audio') {
                              return (
                                <ProtectedAudioPlayer
                                  src={selectedAsset.url}
                                  title={`${activeLesson.title} — ${selectedAsset.name}`}
                                />
                              );
                            }
                            if (assetKind === 'image') {
                              return (
                                <div
                                  onContextMenu={(e) => e.preventDefault()}
                                  className="no-media-save relative overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-black/90"
                                >
                                  <ProtectedCourseImage
                                    src={selectedAsset.url}
                                    alt={selectedAsset.name}
                                    className="no-media-save max-h-[420px] w-full object-contain"
                                  />
                                </div>
                              );
                            }
                            return (
                              <ProtectedDocumentStage
                                mediaUrl={selectedAsset.url}
                                filename={selectedAsset.name}
                                title={selectedAsset.name}
                              />
                            );
                          })()}
                        </div>
                      ) : (() => {
                        const { stageMediaUrl, stageFilename, stageType } = activeStageInfo;
                        if (!stageMediaUrl) return null;

                        if (stageType === 'video') {
                          return (
                            <ProtectedVideoPlayer
                              key={activeLesson.id}
                              src={stageMediaUrl}
                              altSrc={activeLesson.altMediaUrl}
                              poster={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                              title={`Lesson ${activeLesson.order}: ${activeLesson.title}`}
                              viewerLabel={viewerLabel}
                              preventSkipAhead={canTrackCompletion && !isActiveLessonCompleted}
                              initialWatchedRanges={initialActiveWatch?.ranges}
                              initialResumeTime={initialActiveWatch?.lastPosition || 0}
                              onWatchProgress={(snap) => handleMediaWatchProgress(activeLesson.id, snap)}
                              onVerifiedComplete={() => void handleVerifiedLessonComplete(activeLesson)}
                            />
                          );
                        }
                        if (stageType === 'audio') {
                          return (
                            <ProtectedAudioPlayer
                              key={activeLesson.id}
                              src={stageMediaUrl}
                              title={`Lesson ${activeLesson.order}: ${activeLesson.title}`}
                              preventSkipAhead={canTrackCompletion && !isActiveLessonCompleted}
                              initialWatchedRanges={initialActiveWatch?.ranges}
                              initialResumeTime={initialActiveWatch?.lastPosition || 0}
                              onWatchProgress={(snap) => handleMediaWatchProgress(activeLesson.id, snap)}
                              onVerifiedComplete={() => void handleVerifiedLessonComplete(activeLesson)}
                            />
                          );
                        }
                        if (stageType === 'image') {
                          return (
                            <div
                              onContextMenu={(e) => e.preventDefault()}
                              onDragStart={(e) => e.preventDefault()}
                              className="no-media-save relative overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-black/90"
                            >
                              <ProtectedCourseImage
                                src={stageMediaUrl}
                                alt={`Lesson ${activeLesson.order}: ${activeLesson.title}`}
                                className="no-media-save max-h-[440px] w-full object-contain"
                              />
                            </div>
                          );
                        }
                        if (stageType === 'document') {
                          return (
                            <ProtectedDocumentStage
                              mediaUrl={stageMediaUrl}
                              filename={stageFilename}
                              title={activeLesson.title}
                            />
                          );
                        }
                        return (
                          <div
                            onContextMenu={(e) => e.preventDefault()}
                            className="no-media-save overflow-hidden rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)]"
                          >
                            <ProtectedCourseImage
                              src={stageMediaUrl}
                              alt={`${activeLesson.title} — course lesson visual`}
                              className="no-media-save max-h-72 w-full object-cover"
                            />
                          </div>
                        );
                      })()}

                      {/* Attached Study Assets */}
                      {activeLesson.assets && activeLesson.assets.length > 0 && (
                        <section className="min-w-0 border-t border-[var(--lg-border)] pt-4">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h4 className="font-serif-display flex items-center gap-1.5 text-sm font-semibold text-[var(--text-espresso)]">
                              <Paperclip className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                              <span>Lesson Study Assets</span>
                            </h4>
                            <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                              {activeLesson.assets.length} attached
                            </span>
                          </div>
                          <div className="mt-2.5 divide-y divide-[var(--lg-border)]">
                            {activeLesson.assets.map((asset, aIdx) => {
                              const isCurrent = selectedAsset?.id === asset.id;
                              return (
                                <div
                                  key={asset.id || aIdx}
                                  className="flex min-w-0 items-center justify-between gap-3 py-2.5"
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <span className="font-mono-tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--lg-surface-subtle)] text-[11px] font-semibold text-[var(--brand-pine)]">
                                      {String(aIdx + 1).padStart(2, '0')}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p title={asset.name} className="truncate text-xs font-semibold text-[var(--text-espresso)]">
                                        {asset.name}
                                      </p>
                                      <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                                        <span className="capitalize">{asset.type || 'Asset'}</span>
                                        {asset.size ? ` · ${(asset.size / (1024 * 1024)).toFixed(1)} MB` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedAsset(isCurrent ? null : asset)}
                                    className={`min-h-[36px] shrink-0 rounded-full px-3.5 py-1 text-xs font-medium transition-colors ${
                                      isCurrent
                                        ? 'bg-[#00D68F] font-semibold text-[#041B16]'
                                        : 'border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]'
                                    }`}
                                  >
                                    {isCurrent ? 'Viewing' : 'Open'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      )}

                      {/* Study Notes */}
                      {Boolean(activeLesson.notes && activeLesson.notes.trim() !== cleanDescription.trim()) && (
                        <section className="min-w-0 border-t border-[var(--lg-border)] pt-4">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h4 className="font-serif-display text-sm font-semibold text-[var(--text-espresso)]">
                              Lesson {activeLesson.order} Notes
                            </h4>
                            <span className="text-xs text-[var(--text-muted)]">
                              {lessonTypeLabel(activeLesson.contentType)}
                            </span>
                          </div>
                          <p className="mt-2 max-w-prose whitespace-pre-line break-words text-sm leading-relaxed text-[var(--text-umber)]">
                            {activeLesson.notes}
                          </p>
                        </section>
                      )}

                      {/* Lesson Q&A / Comments */}
                      {!isEmbeddedCourseId(course.id) && !activeLesson.lockedPlaceholder && (
                        <LessonQAPanel
                          courseId={course.id}
                          lessonId={activeLesson.id}
                          lessonOrder={activeLesson.order}
                          creatorId={course.creatorId}
                          userId={userId}
                          userName={studentName || viewerLabel || 'Learner'}
                          isOwner={isOwner}
                          isAdmin={isAdmin}
                          isDemo={isDemo}
                          onOpenAuth={onOpenAuth}
                        />
                      )}
                    </div>
                  )}
                </>
              ) : null}

              {/* About This Course */}
              {Boolean(cleanDescription && cleanDescription.trim()) && (
                <section className="min-w-0 border-t border-[var(--lg-border)] pt-5">
                  <h4 className="font-serif-display text-sm font-semibold text-[var(--text-espresso)]">
                    About this course
                  </h4>
                  <p className="mt-2 max-w-prose whitespace-pre-line break-words text-sm leading-relaxed text-[var(--text-umber)]">
                    {cleanDescription}
                  </p>
                </section>
              )}

              {/* Private Course Release Files */}
              {!isEmbeddedCourseId(course.id) && (
                <div className="border-t border-[var(--lg-border)] pt-5">
                  <CourseFilesManager
                    courseId={course.id}
                    courseTitle={course.title}
                    coursePrice={course.price}
                    courseStatus={course.status}
                    mode="classroom"
                    canUpload={isStrictOwner}
                    canDelete={Boolean(isStrictOwner || isAdmin || isPlatformOwner)}
                    canDownload={canAccessAll}
                    isDemo={isDemo}
                    onEnroll={onEnroll}
                    onOpenAuth={onOpenAuth}
                  />
                </div>
              )}
            </div>

            {/* RIGHT: Curriculum Outline & Course Sidebar */}
            <aside className={`${mobilePane === 'lesson' ? 'hidden lg:block' : 'block'} min-w-0 space-y-6`}>
              <div>
                <div className="flex items-baseline justify-between gap-2 border-b border-[var(--lg-border)] pb-3">
                  <h3 className="font-serif-display text-base font-semibold text-[var(--text-espresso)]">
                    Curriculum
                  </h3>
                  <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                    {canTrackCompletion
                      ? `${completedCount}/${lessons.length} done`
                      : `${lessons.length} ${lessons.length === 1 ? 'lesson' : 'lessons'}`}
                  </span>
                </div>

                {canTrackCompletion && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-xs text-[var(--text-umber)]">
                      <span>Progress</span>
                      <span className="font-mono-tabular font-semibold text-[var(--brand-mint-ink)]">
                        {completionPct}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
                      <div
                        className="h-full rounded-full bg-[#00D68F] transition-all duration-300"
                        style={{ width: `${completionPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-2 max-h-[460px] divide-y divide-[var(--lg-border)] overflow-y-auto lg:pr-1">
                  {lessons.map((lesson, idx) => {
                    const isSelected = idx === safeIndex;
                    const unlocked =
                      !lesson.lockedPlaceholder && (canAccessAll || lesson.isFreePreview);
                    const isDone = completedSet.has(lesson.id);
                    const rowWatch = lessonWatchMap[lesson.id];
                    const rowPct =
                      !isDone && rowWatch && rowWatch.duration > 0
                        ? Math.min(99, Math.round(computeWatchedRatio(rowWatch.ranges, rowWatch.duration) * 100))
                        : 0;
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => {
                          setActiveLessonIndex(idx);
                          setMobilePane('lesson');
                        }}
                        className={`flex min-h-[58px] w-full min-w-0 items-start gap-3 rounded-xl px-2.5 py-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[var(--lg-surface-subtle)]'
                            : 'hover:bg-[var(--lg-surface-hover)]'
                        }`}
                      >
                        <span
                          className={`font-mono-tabular mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                            isSelected
                              ? 'bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                              : isDone
                              ? 'bg-[#00D68F] text-[#041B16]'
                              : 'bg-[var(--lg-surface-subtle)] text-[var(--text-muted)]'
                          }`}
                        >
                          {String(lesson.order).padStart(2, '0')}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p
                              className={`truncate text-xs font-semibold ${
                                isSelected ? 'text-[var(--brand-pine)]' : 'text-[var(--text-espresso)]'
                              }`}
                            >
                              {lesson.title}
                            </p>
                            {!unlocked ? (
                              <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                            ) : canTrackCompletion ? (
                              isDone ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--brand-mint-ink)]" />
                              ) : (
                                <Circle className="h-3.5 w-3.5 shrink-0 text-[var(--lg-border)]" />
                              )
                            ) : (
                              <Play className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                            )}
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                            <LessonTypeIcon type={lesson.contentType} />
                            <span>{lessonTypeLabel(lesson.contentType)}</span>
                            {lesson.durationLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{lesson.durationLabel}</span>
                              </>
                            )}
                            {canTrackCompletion && rowPct > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-tabular font-medium text-[var(--brand-mint-ink)]">
                                  {rowPct}%
                                </span>
                              </>
                            )}
                            {lesson.isFreePreview && !canAccessAll && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[var(--brand-mint-ink)]">Free</span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Completion Certificate Section */}
              {course.status === 'approved' && !previewBanner && (
                <div className="border-t border-[var(--lg-border)] pt-4 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[var(--text-espresso)]">
                    <Award className="h-4 w-4 shrink-0 text-[var(--brand-pine)]" />
                    <span>Completion Certificate</span>
                  </div>
                  {!certEnabled ? (
                    <p className="mt-1.5 leading-relaxed text-[var(--text-muted)]">
                      Certificates are currently disabled for this course.
                    </p>
                  ) : earnedCert ? (
                    <div className="mt-2.5 space-y-2.5">
                      <p className="font-medium text-[var(--lg-success-text)]">
                        Earned · <span className="font-mono-tabular">{earnedCert.certificateCode}</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setCertPreviewOpen(true)}
                          className="min-h-[36px] rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          disabled={downloadingCertPdf}
                          onClick={() => void handleDownloadCertificate()}
                          className="min-h-[36px] rounded-full bg-[var(--lg-cta-bg)] px-3.5 py-1 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                        >
                          {downloadingCertPdf ? 'PDF...' : 'Download PDF'}
                        </button>
                      </div>
                    </div>
                  ) : !userId || isDemo ? (
                    <p className="mt-1.5 leading-relaxed text-[var(--text-umber)]">
                      Sign in and finish all {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'} to earn a verified certificate.
                    </p>
                  ) : (
                    <p className="mt-1.5 leading-relaxed text-[var(--text-umber)]">
                      Watch and complete all {lessons.length} full {lessons.length === 1 ? 'lesson' : 'lessons'} to generate your PDF certificate.
                    </p>
                  )}
                </div>
              )}

              {/* Course Ratings */}
              {course.status === 'approved' && !previewBanner && !isEmbeddedCourseId(course.id) && (
                <div className="border-t border-[var(--lg-border)] pt-4">
                  <RateTargetPanel
                    targetType="course"
                    targetId={course.id}
                    targetOwnerId={course.creatorId}
                    targetLabel={course.title}
                    compact
                  />
                </div>
              )}

              {/* Protection Note */}
              <div className="border-t border-[var(--lg-border)] pt-4 text-xs text-[var(--text-muted)]">
                <p className="flex items-center gap-1.5 font-medium text-[var(--text-espresso)]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--brand-mint-ink)]" />
                  <span>Protected In-App Learning</span>
                </p>
                <p className="mt-1 leading-relaxed">
                  Videos, notes, and visual plates stream inside SkillSwap with expiring authorized links.
                </p>
              </div>
            </aside>
          </div>
        </div>

        {/* Sticky Footer Bar */}
        <footer className="shrink-0 border-t border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-3.5 sm:px-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono-tabular text-base font-semibold text-[var(--text-espresso)] sm:text-lg">
                {course.price === 0 ? 'Free' : `${course.price} SkillCoins`}
              </p>
              {course.price > 0 && !isEnrolled && !isOwner && (
                <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                  Balance: {walletBalance} SC
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => setReporting((r) => !r)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-2 text-xs font-medium text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
                >
                  <Flag className="h-3.5 w-3.5" />
                  <span>Report</span>
                </button>
              )}

              {isOwner ? (
                <button
                  type="button"
                  onClick={onManage}
                  className="min-h-[42px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] sm:text-sm"
                >
                  Manage course
                </button>
              ) : course.status !== 'approved' ? (
                <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] px-4 py-2 text-xs font-medium text-[var(--brand-pine)]">
                  Awaiting approval
                </span>
              ) : isEnrolled ? (
                <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-success-text)] sm:text-sm">
                  <BookOpen className="h-4 w-4" />
                  <span>Enrolled</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onEnroll}
                  disabled={isDemo && course.price > 0}
                  className="min-h-[42px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50 sm:text-sm"
                >
                  {isDemo && course.price > 0
                    ? 'Sign in to buy'
                    : course.price === 0
                    ? 'Enroll free'
                    : `Buy for ${course.price} SC`}
                </button>
              )}
            </div>
          </div>

          {reporting && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onReport(reason, details);
                setReporting(false);
                setReason('');
                setDetails('');
              }}
              className="mt-3.5 space-y-2.5 border-t border-[var(--lg-border)] pt-3.5"
            >
              <p className="text-xs font-semibold text-[var(--text-espresso)]">Submit moderation report</p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={120}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Reason (e.g. broken media, misleading info)"
                  className="min-h-[40px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-xs"
                />
                <input
                  type="text"
                  maxLength={1000}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Optional details for moderators..."
                  className="min-h-[40px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReporting(false)}
                  className="min-h-[36px] rounded-full px-3.5 text-xs font-medium text-[var(--text-umber)] hover:text-[var(--text-espresso)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[36px] rounded-full bg-[#FF5A36] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  Submit report
                </button>
              </div>
            </form>
          )}
        </footer>
      </div>

      <ConfirmDialog
        open={Boolean(deletingLesson)}
        title="Delete Single Lesson"
        description={
          deletingLesson
            ? `Permanently delete Lesson ${deletingLesson.order} ("${deletingLesson.title}")?${
                canInspectCourseId ? ` Lesson ID: ${deletingLesson.id}.` : ''
              } This deletes this lesson only.`
            : ''
        }
        confirmLabel="Delete This Lesson"
        tone="danger"
        busy={busyDeleteLesson}
        onConfirm={() => void handleDeleteLesson()}
        onCancel={() => setDeletingLesson(null)}
      />

      {certPreviewOpen && earnedCert && (
        <CertificatePreviewModal
          certificate={earnedCert}
          onClose={() => setCertPreviewOpen(false)}
          onOpenVerifyPage={handleOpenVerifyFromModal}
        />
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
