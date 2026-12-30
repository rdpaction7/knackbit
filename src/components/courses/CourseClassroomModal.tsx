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
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { CourseFilesManager } from '@/src/components/courses/CourseFilesManager';
import { CertificatePreviewModal } from '@/src/components/certificates/CertificatePreviewCard';
import { RateTargetPanel } from '@/src/components/ratings/StarRating';
import { useToast } from '@/src/components/ui/Toast';
import { GENERATED_IMAGES } from '@/src/lib/constants';
import { EMBEDDED_COURSE_LESSONS, isEmbeddedCourseId } from '@/src/lib/embeddedCourses';
import { parseCourseMetaFromDescription } from '@/src/lib/courseMeta';
import { downloadCertificatePdf } from '@/src/lib/certificatePdf';
import { resolveInlineMediaUrl } from '@/src/services/apiService';
import { useAuthorizedPrivateMediaUrl } from '@/src/services/courseFilesService';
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

export function inferLessonTypeFromFilename(filename: string, url = ''): LessonContentType {
  const target = `${filename} ${url}`.toLowerCase();
  if (/\.(mp4|webm|mov|m4v|ogv)(\?|#|$)/.test(target)) return 'video';
  if (/\.(mp3|wav|ogg|m4a|aac|flac)(\?|#|$)/.test(target)) return 'audio';
  if (/\.(png|jpe?g|webp|gif|svg|avif)(\?|#|$)/.test(target)) return 'image';
  if (/\.(pdf|docx?|pptx?|xlsx?|txt|md|csv)(\?|#|$)/.test(target)) return 'document';
  return 'document';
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
      isFreePreview: true,
      createdAt: null,
      updatedAt: null,
    });
  }

  return built;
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
    if (fetchedLessons.length > 0) return fetchedLessons;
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
    return merged;
  }

  return buildFallbackLessons(course);
}

function lessonTypeLabel(type: LessonContentType): string {
  switch (type) {
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'image':
      return 'Visual Study';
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

function ProtectedAudioPlayer({ src, title }: { src: string; title: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const { resolvedUrl, loading: resolvingAudio, error: audioAuthError } = useAuthorizedPrivateMediaUrl(src);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);

  const fmt = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  useEffect(() => {
    setPlaying(false);
    setCurrent(0);
    setDuration(0);
  }, [src, resolvedUrl]);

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

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="no-media-save min-w-0 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3.5 sm:p-4"
    >
      <audio
        ref={audioRef}
        src={resolvedUrl || undefined}
        preload="metadata"
        controlsList="nodownload noplaybackrate"
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          e.currentTarget.playbackRate = speed;
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Headphones className="h-4 w-4 shrink-0 text-[#8C6239]" />
          <p className="truncate text-sm font-medium text-[#231B15]">{title}</p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#847566]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#4E5D42]" />
          In-App Audio
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void toggle()}
          aria-label={playing ? 'Pause audio' : 'Play audio'}
          className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#231B15] text-[#FAF7F2] hover:bg-[#3A2E25]"
        >
          {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
        </button>

        <button
          type="button"
          onClick={() => {
            if (audioRef.current) audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 10);
          }}
          aria-label="Back 10 seconds"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#F3EDE2]"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            if (audioRef.current) {
              audioRef.current.currentTime = Math.min(duration || 0, audioRef.current.currentTime + 10);
            }
          }}
          aria-label="Forward 10 seconds"
          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#F3EDE2]"
        >
          <RotateCw className="h-4 w-4" />
        </button>

        <input
          type="range"
          min={0}
          max={duration > 0 ? duration : 1}
          step={0.1}
          value={Math.min(current, duration > 0 ? duration : 1)}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (audioRef.current) audioRef.current.currentTime = val;
            setCurrent(val);
          }}
          aria-label="Audio seek timeline"
          className="min-w-[120px] flex-1 cursor-pointer accent-[#8C6239]"
        />

        <span className="font-mono-tabular text-xs text-[#5E5044]">
          {fmt(current)} / {fmt(duration)}
        </span>

        <button
          type="button"
          onClick={() => {
            const rates = [1, 1.25, 1.5, 1.75, 2, 0.75];
            const idx = rates.indexOf(speed);
            setSpeed(rates[(idx + 1) % rates.length]);
          }}
          className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
        >
          <Gauge className="h-3.5 w-3.5 text-[#8C6239]" />
          <span className="font-mono-tabular">{speed}x</span>
        </button>
      </div>
      {resolvingAudio && (
        <p className="mt-2 text-[11px] text-[#847566]">Authorizing private audio stream...</p>
      )}
      {audioAuthError && (
        <p className="mt-2 text-[11px] text-[#A1452C]">{audioAuthError}</p>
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
  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center bg-[#18130F] text-xs text-[#FAF7F2]/80">
        Authorizing protected image...
      </div>
    );
  }
  if (error || !resolvedUrl) {
    return (
      <div className="flex h-48 items-center justify-center bg-[#18130F] px-4 text-center text-xs text-[#F29D87]">
        {error || 'Unable to load image.'}
      </div>
    );
  }
  return (
    <img
      src={resolvedUrl}
      alt={alt}
      draggable={false}
      referrerPolicy="no-referrer"
      onContextMenu={(e) => e.preventDefault()}
      className={className}
    />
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

  if (!mediaUrl) return null;

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="no-media-save overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FFFDF9]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#E2D8C8] bg-[#F3EDE2]/60 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-[#8C6239]" />
          <span className="truncate text-xs font-medium text-[#231B15]">
            {filename || title}
          </span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#5E5044]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#4E5D42]" />
          In-Site Reader
        </span>
      </div>

      {authorizingDoc ? (
        <div className="flex h-[240px] items-center justify-center bg-[#FAF7F2] text-xs text-[#5E5044]">
          Authorizing protected document...
        </div>
      ) : docAuthError ? (
        <div className="p-4 text-xs text-[#A1452C]">{docAuthError}</div>
      ) : isPlainText && !isLocalOrProxy ? (
        <div className="p-4 text-xs text-[#5E5044]">
          Read the complete structured guide in the Lesson Notes section below.
        </div>
      ) : (
        <div className="relative h-[300px] w-full bg-[#FAF7F2] sm:h-[420px]">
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

  useEffect(() => {
    setSelectedAsset(null);
  }, [activeLessonIndex]);

  const { showToast } = useToast();
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [deletingLesson, setDeletingLesson] = useState<CourseLesson | null>(null);
  const [busyDeleteLesson, setBusyDeleteLesson] = useState(false);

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

  const canAccessAll =
    isEnrolled ||
    isOwner ||
    isAdmin ||
    course.price === 0;

  useEffect(() => {
    let active = true;
    setActiveLessonIndex(0);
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

  const completedSet = useMemo(
    () => new Set(courseProgress?.completedLessonIds || []),
    [courseProgress?.completedLessonIds]
  );
  const completedCount = lessons.filter((l) => completedSet.has(l.id)).length;
  const totalLessonsCount = Math.max(1, lessons.length);
  const completionPct = Math.min(100, Math.round((completedCount / totalLessonsCount) * 100));
  const isCourseCompleted = Boolean(courseProgress?.completed) || completedCount >= totalLessonsCount;
  const isActiveLessonCompleted = Boolean(activeLesson && completedSet.has(activeLesson.id));

  const handleToggleLessonComplete = async (lesson: CourseLesson, nextCompleted: boolean) => {
    if (!userId || isDemo) {
      onOpenAuth?.();
      return;
    }
    if (!canTrackCompletion || savingCompletion) return;
    if (!nextCompleted && earnedCert) {
      showToast('Lessons stay marked completed after your certificate has been issued.', 'info');
      return;
    }
    setSavingCompletion(true);
    try {
      const result = await markLessonCompletedAndMaybeIssueCertificate({
        course,
        userId,
        studentName: studentName || viewerLabel || 'SkillSwap Learner',
        lessonId: lesson.id,
        totalLessons: totalLessonsCount,
        markCompleted: nextCompleted,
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
      } else if (nextCompleted) {
        showToast(`Lesson ${lesson.order} marked complete.`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save lesson progress.', 'error');
    } finally {
      setSavingCompletion(false);
    }
  };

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
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[#231B15]/55 sm:items-center sm:p-4 lg:p-6"
    >
      <div className="lg-modal relative flex max-h-[94dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-[28px] sm:max-h-[92vh] sm:rounded-[28px]">
        {/* Top Course Header Bar */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2D8C8] bg-[#FAF7F2] px-4 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-[#847566]">
              <span>{course.category}</span>
              <span aria-hidden="true"> · </span>
              <span>{course.level}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono-tabular">{lessons.length} lesson{lessons.length === 1 ? '' : 's'}</span>
              <span aria-hidden="true"> · </span>
              <span className="font-mono-tabular">{course.uniqueViewsCount} unique views</span>
            </p>
            <h2 className="mt-1 break-words font-serif-display text-lg font-semibold leading-snug text-[#231B15] sm:text-2xl">
              {course.title}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-[#5E5044]">Instructed by {course.creatorName}</span>
              {canInspectCourseId && (
                <>
                  <span aria-hidden="true" className="text-[#847566]">·</span>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(course.id, 'Course ID')}
                    title="Click to copy Course ID for admin commands (/approvecourse, /suspendcourse, /deletecourse, /denycourse)"
                    className="font-mono-tabular inline-flex items-center gap-1 rounded border border-[#8C6239]/40 bg-[#F3EDE2] px-2 py-0.5 text-[11px] font-semibold text-[#8C6239] transition-colors hover:bg-[#EAE1D2]"
                  >
                    {copiedText === course.id ? <Check className="h-3 w-3 text-[#4E5D42]" /> : <Copy className="h-3 w-3" />}
                    <span>ID: {course.id}</span>
                  </button>
                </>
              )}
              {approvedByFromDesc && (
                <span className="inline-flex items-center rounded border border-[#4E5D42]/40 bg-[#F4F7F1] px-2 py-0.5 text-[11px] font-medium text-[#3F4D34]">
                  Approved by: {approvedByFromDesc}
                </span>
              )}
              {canAccessAll && (
                <span className="font-medium text-[#4E5D42]">· Classroom Unlocked</span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close course classroom"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] text-[#231B15] hover:bg-[#F3EDE2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="min-w-0 flex-1 overflow-x-hidden overflow-y-auto p-3.5 sm:p-6">
          {previewBanner && (
            <div className="mb-4 rounded-xl border border-[#8C6239]/40 bg-[#F3EDE2] px-4 py-3 text-xs text-[#231B15]">
              <p className="font-semibold text-[#8C6239]">Staged Change Preview</p>
              <p className="mt-0.5 text-[#5E5044]">{previewBanner}</p>
            </div>
          )}

          {course.status !== 'approved' && (
            <div className="mb-4 rounded-xl border border-[#8C6239]/35 bg-[#F3EDE2] px-4 py-3 text-xs text-[#231B15]">
              <p className="font-semibold capitalize text-[#8C6239]">
                Status: {course.status === 'pending' ? 'Pending Admin & Owner Approval' : course.status}
              </p>
              <p className="mt-0.5 text-[#5E5044]">
                {course.status === 'pending'
                  ? 'This course request is in the approval queue. No other user can see, enroll, or purchase it until an Owner or Admin approves it.'
                  : course.status === 'draft'
                  ? 'Saved as a private draft. Submit it to send an approval request to the Owner and Admins.'
                  : 'This course is currently not live in the marketplace.'}
              </p>
            </div>
          )}

          {/* Two-Zone Classroom Layout: Main Active Lesson Stage + Curriculum Outline */}
          <div className="grid min-w-0 grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-[minmax(0,1.65fr)_minmax(260px,0.95fr)]">
            {/* LEFT: Active Lesson Stage */}
            <div className="min-w-0 space-y-4">
              {loadingLessons ? (
                <div className="aspect-video w-full animate-pulse rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]/60" />
              ) : activeLesson ? (
                <>
                  {/* Lesson Indicator & Next/Prev Controls */}
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-3 sm:px-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#8C6239]">
                        Lesson {activeLesson.order} of {lessons.length}
                        {activeLesson.durationLabel ? (
                          <span className="font-normal text-[#847566]"> · {activeLesson.durationLabel}</span>
                        ) : null}
                        {activeLesson.isFreePreview && !canAccessAll ? (
                          <span className="font-medium text-[#4E5D42]"> · Free Preview</span>
                        ) : null}
                      </p>
                      <h3 className="mt-0.5 break-words font-serif-display text-base font-semibold leading-snug text-[#231B15] sm:text-lg">
                        {activeLesson.title}
                      </h3>
                      {!activeLesson.lockedPlaceholder &&
                        (canInspectCourseId || ((isAdmin || isOwner) && !isEmbeddedCourseId(course.id))) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {canInspectCourseId && (
                            <button
                              type="button"
                              onClick={() => void copyToClipboard(activeLesson.id, 'Lesson ID')}
                              title="Click to copy Lesson ID for /deletelesson command"
                              className="font-mono-tabular inline-flex items-center gap-1 rounded border border-[#E2D8C8] bg-[#FFFDF9] px-2 py-0.5 text-[10px] text-[#5E5044] transition-colors hover:border-[#8C6239] hover:text-[#231B15]"
                            >
                              {copiedText === activeLesson.id ? (
                                <Check className="h-3 w-3 text-[#4E5D42]" />
                              ) : (
                                <Copy className="h-3 w-3 text-[#8C6239]" />
                              )}
                              <span>Lesson ID: {activeLesson.id}</span>
                            </button>
                          )}

                          {(isAdmin || isOwner) && !isEmbeddedCourseId(course.id) && (
                            <button
                              type="button"
                              onClick={() => setDeletingLesson(activeLesson)}
                              title="Delete this lesson only"
                              className="inline-flex items-center gap-1 rounded border border-[#C86D51]/40 bg-[#FDF3EF] px-2 py-0.5 text-[10px] font-medium text-[#A1452C] transition-colors hover:bg-[#F9E3DA]"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Delete Lesson</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {canTrackCompletion && activeLesson && isActiveLessonUnlocked && (
                        <button
                          type="button"
                          disabled={savingCompletion || (isActiveLessonCompleted && Boolean(earnedCert))}
                          onClick={() =>
                            void handleToggleLessonComplete(activeLesson, !isActiveLessonCompleted)
                          }
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                            isActiveLessonCompleted
                              ? 'border border-[#4E5D42]/40 bg-[#F2F5EE] text-[#324028]'
                              : 'bg-[#4E5D42] text-white hover:bg-[#3F4D34]'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {savingCompletion
                            ? 'Saving...'
                            : isActiveLessonCompleted
                            ? 'Completed'
                            : 'Mark Complete'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={safeIndex <= 0}
                        onClick={() => setActiveLessonIndex((i) => Math.max(0, i - 1))}
                        aria-label="Previous lesson"
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safeIndex >= lessons.length - 1}
                        onClick={() => setActiveLessonIndex((i) => Math.min(lessons.length - 1, i + 1))}
                        aria-label="Next lesson"
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-2.5 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] disabled:opacity-40"
                      >
                        Next
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Course Certificate Earned Banner */}
                  {canTrackCompletion && earnedCert && (
                    <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#8C6239]/40 bg-[#F3EDE2]/80 p-3.5 sm:flex-row sm:items-center sm:px-4">
                      <div className="flex items-start gap-2.5">
                        <Award className="mt-0.5 h-5 w-5 shrink-0 text-[#8C6239]" />
                        <div>
                          <p className="text-xs font-semibold text-[#231B15]">
                            Course Completed · Certificate Ready ({earnedCert.certificateCode})
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#5E5044]">
                            Issued to {earnedCert.studentName} on {earnedCert.completionDate}.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setCertPreviewOpen(true)}
                          className="rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#FAF7F2]"
                        >
                          Preview Certificate
                        </button>
                        <button
                          type="button"
                          disabled={downloadingCertPdf}
                          onClick={() => void handleDownloadCertificate()}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {downloadingCertPdf ? 'PDF...' : 'Download PDF'}
                        </button>
                      </div>
                    </div>
                  )}

                  {canTrackCompletion && isCourseCompleted && !earnedCert && certEnabled && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#4E5D42]/40 bg-[#F4F7F1] p-3.5">
                      <div className="flex items-center gap-2 text-xs text-[#324028]">
                        <Award className="h-4 w-4 shrink-0" />
                        <span className="font-medium">All lessons completed! Claim your completion certificate.</span>
                      </div>
                      <button
                        type="button"
                        disabled={savingCompletion}
                        onClick={() => void handleClaimDelayedCertificate()}
                        className="rounded-lg bg-[#4E5D42] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#3F4D34] disabled:opacity-50"
                      >
                        {savingCompletion ? 'Issuing...' : 'Generate Certificate'}
                      </button>
                    </div>
                  )}

                  {/* Active Lesson Viewer */}
                  {!isActiveLessonUnlocked ? (
                    <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]/65 p-6 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#E2D8C8] bg-[#FFFDF9] text-[#8C6239]">
                        <Lock className="h-5 w-5" />
                      </div>
                      <h4 className="mt-3 font-serif-display text-xl font-semibold text-[#231B15]">
                        Lesson {activeLesson.order} is Locked
                      </h4>
                      <p className="mt-1 max-w-md text-sm text-[#5E5044]">
                        Enroll in this course to stream Lesson {activeLesson.order} and all study guides directly inside SkillSwap.
                      </p>
                      {course.status === 'approved' && (
                        <button
                          type="button"
                          onClick={onEnroll}
                          disabled={isDemo && course.price > 0}
                          className="mt-4 min-h-[44px] rounded-lg bg-[#231B15] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
                        >
                          {isDemo && course.price > 0
                            ? 'Sign In to Buy'
                            : course.price === 0
                            ? 'Enroll Free to Unlock'
                            : `Buy Course for ${course.price} SC`}
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="min-w-0 space-y-4">
                      {/* Active Media Stage: Either selected attached asset or main lesson media */}
                      {selectedAsset ? (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#8C6239]/40 bg-[#F3EDE2] px-3.5 py-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2">
                              <Paperclip className="h-4 w-4 shrink-0 text-[#8C6239]" />
                              <span className="truncate font-semibold text-[#231B15]">
                                Attached Asset: {selectedAsset.name}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedAsset(null)}
                              className="shrink-0 rounded-lg bg-[#231B15] px-2.5 py-1 text-[11px] font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
                            >
                              Back to Main Lesson
                            </button>
                          </div>

                          {selectedAsset.type === 'video' ? (
                            <ProtectedVideoPlayer
                              src={selectedAsset.url}
                              poster={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                              title={`${activeLesson.title} — ${selectedAsset.name}`}
                              viewerLabel={viewerLabel}
                            />
                          ) : selectedAsset.type === 'audio' ? (
                            <ProtectedAudioPlayer
                              src={selectedAsset.url}
                              title={`${activeLesson.title} — ${selectedAsset.name}`}
                            />
                          ) : selectedAsset.type === 'image' ? (
                            <div
                              onContextMenu={(e) => e.preventDefault()}
                              className="no-media-save relative overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#18130F]"
                            >
                              <ProtectedCourseImage
                                src={selectedAsset.url}
                                alt={selectedAsset.name}
                                className="no-media-save max-h-[420px] w-full object-contain"
                              />
                              <div className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[10px] font-medium text-[#FAF7F2]">
                                <ShieldCheck className="h-3 w-3 text-[#D4A373]" />
                                Protected Asset
                              </div>
                            </div>
                          ) : (
                            <ProtectedDocumentStage
                              mediaUrl={selectedAsset.url}
                              filename={selectedAsset.name}
                              title={selectedAsset.name}
                            />
                          )}
                        </div>
                      ) : activeLesson.contentType === 'video' && activeLesson.mediaUrl ? (
                        <ProtectedVideoPlayer
                          src={activeLesson.mediaUrl}
                          altSrc={activeLesson.altMediaUrl}
                          poster={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                          title={`Lesson ${activeLesson.order}: ${activeLesson.title}`}
                          viewerLabel={viewerLabel}
                        />
                      ) : activeLesson.contentType === 'audio' && activeLesson.mediaUrl ? (
                        <ProtectedAudioPlayer
                          src={activeLesson.mediaUrl}
                          title={`Lesson ${activeLesson.order}: ${activeLesson.title}`}
                        />
                      ) : activeLesson.contentType === 'image' && activeLesson.mediaUrl ? (
                        <div
                          onContextMenu={(e) => e.preventDefault()}
                          onDragStart={(e) => e.preventDefault()}
                          className="no-media-save relative overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#18130F]"
                        >
                          <ProtectedCourseImage
                            src={activeLesson.mediaUrl}
                            alt={`Lesson ${activeLesson.order}: ${activeLesson.title}`}
                            className="no-media-save max-h-[420px] w-full object-contain"
                          />
                          <div className="pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[10px] font-medium text-[#FAF7F2]">
                            <ShieldCheck className="h-3 w-3 text-[#D4A373]" />
                            In-Site Plate
                          </div>
                        </div>
                      ) : activeLesson.contentType === 'document' && activeLesson.mediaUrl ? (
                        <ProtectedDocumentStage
                          mediaUrl={activeLesson.mediaUrl}
                          filename={activeLesson.filename}
                          title={activeLesson.title}
                        />
                      ) : activeLesson.mediaUrl ? (
                        <div
                          onContextMenu={(e) => e.preventDefault()}
                          className="no-media-save overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]"
                        >
                          <ProtectedCourseImage
                            src={activeLesson.mediaUrl}
                            alt={`${activeLesson.title} — course lesson illustration`}
                            className="no-media-save max-h-64 w-full object-cover"
                          />
                        </div>
                      ) : null}

                      {/* Attached Study Assets & Materials (Up to 10 Files) */}
                      {activeLesson.assets && activeLesson.assets.length > 0 && (
                        <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3.5 sm:p-5">
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[#E2D8C8] pb-2.5">
                            <div className="flex min-w-0 items-center gap-2">
                              <Paperclip className="h-4 w-4 shrink-0 text-[#8C6239]" />
                              <h4 className="text-xs font-semibold text-[#8C6239]">
                                Lesson Study Assets &amp; Files ({activeLesson.assets.length}/10)
                              </h4>
                            </div>
                            <span className="shrink-0 text-[11px] text-[#847566]">
                              In-Website Streaming
                            </span>
                          </div>
                          <div className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                            {activeLesson.assets.map((asset, aIdx) => {
                              const isCurrent = selectedAsset?.id === asset.id;
                              return (
                                <div
                                  key={asset.id || aIdx}
                                  className={`flex min-w-0 max-w-full items-center justify-between gap-2.5 overflow-hidden rounded-lg border p-2.5 text-xs transition-colors ${
                                    isCurrent
                                      ? 'border-[#8C6239] bg-[#FFFDF9] shadow-xs'
                                      : 'border-[#E2D8C8] bg-[#FFFDF9]/80 hover:bg-[#FFFDF9]'
                                  }`}
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-2">
                                    <span className="font-mono-tabular flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#F3EDE2] text-[11px] font-semibold text-[#8C6239]">
                                      {aIdx + 1}
                                    </span>
                                    <div className="min-w-0 flex-1">
                                      <p title={asset.name} className="truncate font-medium text-[#231B15]">
                                        {asset.name}
                                      </p>
                                      <p className="text-[10px] text-[#847566]">
                                        {asset.type ? <span className="capitalize">{asset.type}</span> : 'Asset'}
                                        {asset.size ? ` · ${(asset.size / (1024 * 1024)).toFixed(1)} MB` : ''}
                                      </p>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedAsset(isCurrent ? null : asset)}
                                    className={`shrink-0 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                                      isCurrent
                                        ? 'bg-[#8C6239] text-white'
                                        : 'bg-[#231B15] text-[#FAF7F2] hover:bg-[#3A2E25]'
                                    }`}
                                  >
                                    {isCurrent ? 'Viewing' : 'Study'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* In-Lesson Reading Notes / Guide */}
                      <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3.5 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-xs font-semibold text-[#8C6239]">
                            Lesson {activeLesson.order} Study Notes
                          </h4>
                          <span className="text-[11px] text-[#847566]">
                            {lessonTypeLabel(activeLesson.contentType)}
                          </span>
                        </div>
                        <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-[#231B15]">
                          {activeLesson.notes || cleanDescription}
                        </p>
                      </div>
                    </div>
                  )}
                </>
              ) : null}

              {/* About This Course */}
              <div className="min-w-0 overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3.5 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8]/60 pb-2">
                  <h4 className="text-xs font-semibold text-[#8C6239]">About This Course</h4>
                  {canInspectCourseId && (
                    <button
                      type="button"
                      onClick={() => void copyToClipboard(course.id, 'Course ID')}
                      className="font-mono-tabular inline-flex items-center gap-1 rounded bg-[#F3EDE2] px-2 py-0.5 text-[10px] font-semibold text-[#8C6239] transition-colors hover:bg-[#EAE1D2]"
                    >
                      {copiedText === course.id ? <Check className="h-3 w-3 text-[#4E5D42]" /> : <Copy className="h-3 w-3" />}
                      <span>Course ID: {course.id}</span>
                    </button>
                  )}
                </div>
                <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-[#5E5044]">{cleanDescription}</p>
                {approvedByFromDesc && (
                  <p className="mt-3 rounded-lg border border-[#4E5D42]/30 bg-[#F4F7F1] px-3 py-1.5 text-xs font-medium text-[#3F4D34]">
                    Approved by: {approvedByFromDesc}
                  </p>
                )}
              </div>

              {/* Private Course Release Files (Protected Downloads for Purchasers & Creators) */}
              {!isEmbeddedCourseId(course.id) && (
                <CourseFilesManager
                  courseId={course.id}
                  courseTitle={course.title}
                  coursePrice={course.price}
                  courseStatus={course.status}
                  mode="classroom"
                  canManage={isOwner || isAdmin || isPlatformOwner}
                  canDownload={isEnrolled || isOwner || isAdmin || isPlatformOwner}
                  isDemo={isDemo}
                  onEnroll={onEnroll}
                  onOpenAuth={onOpenAuth}
                />
              )}
            </div>

            {/* RIGHT: Lesson 1, Lesson 2, ... Curriculum List */}
            <aside className="min-w-0 space-y-3">
              <div className="rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3.5">
                <div className="flex items-center justify-between gap-2 border-b border-[#E2D8C8] pb-2.5">
                  <h3 className="font-serif-display text-base font-semibold text-[#231B15]">
                    Course Curriculum
                  </h3>
                  <span className="font-mono-tabular text-xs text-[#847566]">
                    {canTrackCompletion ? `${completedCount}/${lessons.length} done` : `${lessons.length} lessons`}
                  </span>
                </div>

                {canTrackCompletion && (
                  <div className="mt-2.5">
                    <div className="flex items-center justify-between text-[11px] text-[#5E5044]">
                      <span>Course Progress</span>
                      <span className="font-mono-tabular font-semibold text-[#4E5D42]">{completionPct}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#E2D8C8]">
                      <div
                        className="h-full rounded-full bg-[#4E5D42] transition-all duration-300"
                        style={{ width: `${completionPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-2.5 max-h-[420px] space-y-2 overflow-y-auto pr-0.5">
                  {lessons.map((lesson, idx) => {
                    const isSelected = idx === safeIndex;
                    const unlocked =
                      !lesson.lockedPlaceholder && (canAccessAll || lesson.isFreePreview);
                    const isDone = completedSet.has(lesson.id);
                    return (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => setActiveLessonIndex(idx)}
                        className={`flex min-h-[54px] w-full min-w-0 items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          isSelected
                            ? 'border-[#8C6239] bg-[#FFFDF9] shadow-xs'
                            : 'border-[#E2D8C8]/80 bg-[#FFFDF9]/60 hover:bg-[#FFFDF9]'
                        }`}
                      >
                        <span
                          className={`font-mono-tabular mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${
                            isSelected
                              ? 'bg-[#231B15] text-[#FAF7F2]'
                              : isDone
                              ? 'bg-[#4E5D42] text-white'
                              : 'bg-[#F3EDE2] text-[#5E5044]'
                          }`}
                        >
                          {String(lesson.order).padStart(2, '0')}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-[#231B15]">
                              Lesson {lesson.order}: {lesson.title}
                            </p>
                            {!unlocked ? (
                              <Lock className="h-3.5 w-3.5 shrink-0 text-[#847566]" />
                            ) : canTrackCompletion ? (
                              isDone ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#4E5D42]" />
                              ) : (
                                <Circle className="h-3.5 w-3.5 shrink-0 text-[#C9B9A3]" />
                              )
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#4E5D42]" />
                            )}
                          </div>
                          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#847566]">
                            <LessonTypeIcon type={lesson.contentType} />
                            <span>{lessonTypeLabel(lesson.contentType)}</span>
                            {lesson.durationLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{lesson.durationLabel}</span>
                              </>
                            )}
                            {lesson.isFreePreview && !canAccessAll && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#4E5D42]">Free Preview</span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Certificate Status Card */}
              {course.status === 'approved' && !previewBanner && (
                <div className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3.5 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-[#231B15]">
                    <Award className="h-4 w-4 shrink-0 text-[#8C6239]" />
                    <span>Completion Certificate</span>
                  </div>
                  {!certEnabled ? (
                    <p className="mt-1 leading-relaxed text-[#847566]">
                      Certificates are disabled by an administrator for this course.
                    </p>
                  ) : earnedCert ? (
                    <div className="mt-2 space-y-2">
                      <p className="text-[#4E5D42] font-medium">
                        Earned · ID <span className="font-mono-tabular">{earnedCert.certificateCode}</span>
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCertPreviewOpen(true)}
                          className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          disabled={downloadingCertPdf}
                          onClick={() => void handleDownloadCertificate()}
                          className="rounded-lg bg-[#231B15] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
                        >
                          {downloadingCertPdf ? 'PDF...' : 'Download PDF'}
                        </button>
                      </div>
                    </div>
                  ) : !userId || isDemo ? (
                    <p className="mt-1 leading-relaxed text-[#5E5044]">
                      Sign in and complete all {lessons.length} lesson{lessons.length === 1 ? '' : 's'} to earn your verified SkillSwap certificate.
                    </p>
                  ) : (
                    <p className="mt-1 leading-relaxed text-[#5E5044]">
                      Mark all {lessons.length} lesson{lessons.length === 1 ? '' : 's'} complete to automatically generate your PDF certificate.
                    </p>
                  )}
                </div>
              )}

              {/* Course Ratings & Reviews */}
              {course.status === 'approved' && !previewBanner && !isEmbeddedCourseId(course.id) && (
                <div className="rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3.5">
                  <RateTargetPanel
                    targetType="course"
                    targetId={course.id}
                    targetOwnerId={course.creatorId}
                    targetLabel={course.title}
                    compact
                  />
                </div>
              )}

              {/* Access / Protection Note */}
              <div className="rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]/65 p-3.5 text-xs text-[#5E5044]">
                <div className="flex items-center gap-2 font-medium text-[#231B15]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#4E5D42]" />
                  <span>Protected In-Website Learning</span>
                </div>
                <p className="mt-1 leading-relaxed">
                  All course videos, guides, and visual plates stream directly inside SkillSwap without file downloads.
                </p>
              </div>
            </aside>
          </div>
        </div>

        {/* Sticky Footer Bar */}
        <div className="border-t border-[#E2D8C8] bg-[#FAF7F2] px-4 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono-tabular text-base font-semibold text-[#231B15] sm:text-lg">
                {course.price === 0 ? 'Free Enrollment' : `${course.price} SkillCoins`}
              </p>
              {course.price > 0 && !isEnrolled && !isOwner && (
                <p className="text-xs text-[#847566]">Your balance: {walletBalance} SC</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => setReporting((r) => !r)}
                  className="inline-flex min-h-[42px] items-center gap-1 rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-3 py-2 text-xs text-[#5E5044] hover:bg-[#F3EDE2]"
                >
                  <Flag className="h-3.5 w-3.5" />
                  Report
                </button>
              )}

              {isOwner ? (
                <button
                  type="button"
                  onClick={onManage}
                  className="min-h-[42px] rounded-lg bg-[#231B15] px-5 py-2 text-sm font-medium text-white hover:bg-[#3A2E25]"
                >
                  Manage Course & Lessons
                </button>
              ) : course.status !== 'approved' ? (
                <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#8C6239]/35 bg-[#F3EDE2] px-4 py-2 text-xs font-medium text-[#8C6239]">
                  Awaiting Admin Approval
                </span>
              ) : isEnrolled ? (
                <span className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-[#4E5D42]/30 bg-[#F2F5EE] px-4 py-2 text-sm font-medium text-[#324028]">
                  <BookOpen className="h-4 w-4" />
                  Enrolled
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onEnroll}
                  disabled={isDemo && course.price > 0}
                  className="min-h-[42px] rounded-lg bg-[#231B15] px-5 py-2 text-sm font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
                >
                  {isDemo && course.price > 0
                    ? 'Sign In to Buy'
                    : course.price === 0
                    ? 'Enroll Free'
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
              className="mt-3 space-y-2.5 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-4"
            >
              <p className="text-xs font-semibold text-[#231B15]">Submit Moderation Report</p>
              <input
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (e.g. Broken media, misleading description)"
                className="w-full rounded-lg border border-[#E2D8C8] bg-white px-3 py-2 text-xs"
              />
              <textarea
                rows={2}
                maxLength={1000}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Additional details for moderators..."
                className="w-full rounded-lg border border-[#E2D8C8] bg-white px-3 py-2 text-xs"
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setReporting(false)} className="text-xs text-[#5E5044]">
                  Cancel
                </button>
                <button type="submit" className="rounded-lg bg-[#A1452C] px-3 py-1.5 text-xs font-medium text-white">
                  Submit Report
                </button>
              </div>
            </form>
          )}
        </div>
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
