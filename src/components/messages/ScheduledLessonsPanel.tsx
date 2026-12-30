import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeCheck,
  CalendarClock,
  Check,
  Clock,
  FileVideo,
  Lock,
  Play,
  Plus,
  ShieldCheck,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import {
  formatUploadStatsLabel,
  getUploadSizeLimitInfo,
  uploadMessageSwapVideo,
  type UploadProgressInfo,
} from '@/src/services/courseFilesService';
import {
  computeScheduledLessonWindowMs,
  createScheduledVideoLesson,
  markScheduledVideoLessonPlayed,
  respondToScheduledVideoLesson,
  updateDailyVideoSwapLimit,
  updateScheduledVideoLessonStatus,
} from '@/src/services/firestoreService';
import {
  computeRemainingSwapSeconds,
  DAILY_VIDEO_SWAP_PRESETS,
  formatSwapQuotaDuration,
  getTodayUtcDateKey,
} from '@/src/lib/ratingsAndQuota';
import type { ScheduledVideoLesson, VideoSwapQuota } from '@/src/types';

interface ScheduledLessonsPanelProps {
  open: boolean;
  conversationId: string;
  myUid: string;
  myName: string;
  partnerUid: string;
  partnerName: string;
  bothVerified: boolean;
  selfVerified: boolean;
  partnerVerified: boolean;
  blocked: boolean;
  quota: VideoSwapQuota | null;
  lessons: ScheduledVideoLesson[];
  onOpenVerification?: () => void;
  onClose: () => void;
}

function parseTimeMinutes(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formatMinutesAsTime(totalMins: number): string {
  const norm = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const min = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function computeDiffMinutes(startTime: string, endTime: string): number {
  const start = parseTimeMinutes(startTime);
  const end = parseTimeMinutes(endTime);
  if (start === null || end === null) return 0;
  let diff = end - start;
  if (diff <= 0) diff += 1440;
  return diff;
}

function formatCountdown(ms: number): string {
  if (ms <= 0) return 'now';
  const totalSec = Math.ceil(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.ceil(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

export function ScheduledLessonsPanel({
  open,
  conversationId,
  myUid,
  myName,
  partnerUid,
  partnerName,
  bothVerified,
  selfVerified,
  partnerVerified,
  blocked,
  quota,
  lessons,
  onOpenVerification,
  onClose,
}: ScheduledLessonsPanelProps) {
  const { showToast } = useToast();
  useBodyScrollLock(open, onClose);

  const [showForm, setShowForm] = useState(false);
  const [topic, setTopic] = useState('');
  const [scheduledDate, setScheduledDate] = useState(getTodayUtcDateKey());
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('19:00');
  const [notes, setNotes] = useState('');

  const [uploadedVideo, setUploadedVideo] = useState<{
    url: string;
    key: string;
    filename: string;
  } | null>(null);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadStats, setUploadStats] = useState<UploadProgressInfo | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [saving, setSaving] = useState(false);
  const [updatingLimit, setUpdatingLimit] = useState(false);
  const [busyLessonId, setBusyLessonId] = useState<string | null>(null);
  const [activePlaybackLessonId, setActivePlaybackLessonId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) {
      setActivePlaybackLessonId(null);
      return;
    }
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 10_000);
    return () => window.clearInterval(id);
  }, [open]);

  const sizeInfo = useMemo(() => getUploadSizeLimitInfo(), []);

  const computedDurationMinutes = useMemo(
    () => computeDiffMinutes(startTime, endTime),
    [startTime, endTime]
  );

  const windowError = useMemo(() => {
    if (computedDurationMinutes < 15 || computedDurationMinutes > 120) {
      return 'End time must be 15 to 120 minutes after start time.';
    }
    return '';
  }, [computedDurationMinutes]);

  const remainingSeconds = computeRemainingSwapSeconds(quota);
  const dailyLimitSeconds = quota?.dailyLimitSeconds ?? 3600;
  const usedSeconds = quota?.secondsUsed ?? 0;
  const usedPct = Math.min(100, Math.round((usedSeconds / Math.max(1, dailyLimitSeconds)) * 100));
  const quotaNearFull = usedPct >= 85;
  const upcomingCount = lessons.filter(
    (l) => l.status === 'scheduled' || l.status === 'pending_acceptance'
  ).length;

  useEffect(() => {
    if (!activePlaybackLessonId) return;
    const activeLesson = lessons.find((l) => l.id === activePlaybackLessonId);
    if (!activeLesson || activeLesson.status !== 'scheduled') {
      setActivePlaybackLessonId(null);
      return;
    }
    const { endsAtMs } = computeScheduledLessonWindowMs(
      activeLesson.scheduledDate,
      activeLesson.startTime,
      activeLesson.durationMinutes
    );
    const resolvedEnd = activeLesson.endsAtMs || endsAtMs;
    if (nowMs > resolvedEnd) {
      setActivePlaybackLessonId(null);
      showToast('Lesson end time reached. One-time playback window is now closed.', 'info');
    }
  }, [nowMs, activePlaybackLessonId, lessons, showToast]);

  if (!open) return null;

  const handleStartTimeChange = (nextStart: string) => {
    const prevDur =
      computedDurationMinutes >= 15 && computedDurationMinutes <= 120 ? computedDurationMinutes : 60;
    setStartTime(nextStart);
    const parsed = parseTimeMinutes(nextStart);
    if (parsed !== null) {
      setEndTime(formatMinutesAsTime(parsed + prevDur));
    }
  };

  const handleVideoFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > sizeInfo.maxBytes) {
      showToast(`Lesson video must be under ${sizeInfo.maxMb} MB.`, 'error');
      return;
    }
    setUploadingVideo(true);
    setUploadPct(0);
    setUploadStats(null);
    try {
      const res = await uploadMessageSwapVideo(
        conversationId,
        file,
        (pct) => setUploadPct(pct),
        (info) => setUploadStats(info)
      );
      setUploadedVideo({
        url: res.url,
        key: res.name,
        filename: res.displayName || file.name,
      });
      showToast('Lesson video uploaded privately.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to upload lesson video.', 'error');
    } finally {
      setUploadingVideo(false);
    }
  };

  const handleLimitChange = async (seconds: number) => {
    setUpdatingLimit(true);
    try {
      await updateDailyVideoSwapLimit(myUid, seconds);
      showToast(
        `Daily video swap allowance set to ${Math.round((seconds / 3600) * 10) / 10}h/day.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update daily allowance.', 'error');
    } finally {
      setUpdatingLimit(false);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bothVerified || blocked || saving || uploadingVideo) return;
    if (windowError) {
      showToast(windowError, 'error');
      return;
    }
    if (!uploadedVideo) {
      showToast('Please upload your lesson video before sending the invite.', 'error');
      return;
    }
    if (scheduledDate === getTodayUtcDateKey() && computedDurationMinutes * 60 > remainingSeconds) {
      showToast(
        `You only have ${formatSwapQuotaDuration(remainingSeconds)} left today. Raise your allowance up to 2h/day or pick a shorter slot.`,
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      await createScheduledVideoLesson({
        conversationId,
        proposedBy: myUid,
        proposedByName: myName,
        partnerId: partnerUid,
        partnerName,
        topic,
        notes,
        scheduledDate,
        startTime,
        durationMinutes: computedDurationMinutes,
        videoUrl: uploadedVideo.url,
        videoKey: uploadedVideo.key,
        videoFilename: uploadedVideo.filename,
      });
      showToast(`Lesson invite sent to ${partnerName}. Waiting for both to accept.`, 'success');
      setTopic('');
      setNotes('');
      setUploadedVideo(null);
      setUploadPct(0);
      setUploadStats(null);
      setShowForm(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to send lesson invite.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRespond = async (lesson: ScheduledVideoLesson, action: 'accept' | 'decline') => {
    setBusyLessonId(lesson.id);
    try {
      const nextStatus = await respondToScheduledVideoLesson({
        lesson,
        actorUid: myUid,
        actorName: myName,
        action,
      });
      if (action === 'decline') {
        showToast('Lesson invite declined.', 'info');
      } else if (nextStatus === 'scheduled') {
        showToast('Both accepted! Lesson is confirmed for its scheduled window.', 'success');
      } else {
        showToast(`You accepted. Waiting for ${partnerName} to tap Accept.`, 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to respond to invite.', 'error');
    } finally {
      setBusyLessonId(null);
    }
  };

  const handleStatus = async (lesson: ScheduledVideoLesson, nextStatus: 'completed' | 'cancelled') => {
    setBusyLessonId(lesson.id);
    try {
      await updateScheduledVideoLessonStatus({
        lesson,
        actorUid: myUid,
        nextStatus,
      });
      if (activePlaybackLessonId === lesson.id) {
        setActivePlaybackLessonId(null);
      }
      showToast(
        nextStatus === 'completed'
          ? `Lesson completed (${lesson.durationMinutes} min logged to daily quota).`
          : 'Lesson cancelled.',
        nextStatus === 'completed' ? 'success' : 'info'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to update lesson status.', 'error');
    } finally {
      setBusyLessonId(null);
    }
  };

  const handleMarkFirstPlay = (lesson: ScheduledVideoLesson) => {
    void markScheduledVideoLessonPlayed({ lesson, actorUid: myUid }).catch(() => {});
  };

  const modalContent = (
    <div
      className="ss-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Scheduled Video Lessons"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="lg-modal ss-modal-frame max-w-2xl rounded-[24px]">
        {/* Sticky Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--lg-border)] px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--brand-mint-ink)]">
              <CalendarClock className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-[var(--text-espresso)] sm:text-base">
                Scheduled Video Lessons
              </h2>
              <p className="font-mono-tabular truncate text-[11px] text-[var(--text-muted)]">
                {upcomingCount} active · {formatSwapQuotaDuration(remainingSeconds)} left today
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {bothVerified && !blocked && (
              <button
                type="button"
                onClick={() => setShowForm((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[var(--lg-cta-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
              >
                {showForm ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                <span>{showForm ? 'Close' : 'Upload Lesson'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scheduled lessons modal"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Modal Body */}
        <div className="min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 text-xs sm:px-6">
          {/* Daily 1-2h Quota Card */}
          <div className="min-w-0 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3.5">
            <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--text-espresso)]">
                    Daily Video Swap Allowance
                  </span>
                  <span className="font-mono-tabular text-[11px] text-[var(--text-umber)]">
                    <strong className="text-[var(--text-espresso)]">
                      {formatSwapQuotaDuration(usedSeconds)}
                    </strong>
                    {' / '}
                    {formatSwapQuotaDuration(dailyLimitSeconds)} used
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      quotaNearFull ? 'bg-[#FF5A36]' : 'bg-[#00D68F]'
                    }`}
                    style={{ width: `${usedPct}%` }}
                  />
                </div>
              </div>

              <div
                className="ss-segmented-track shrink-0 self-start sm:self-center"
                role="group"
                aria-label="Set daily video swap limit"
              >
                {DAILY_VIDEO_SWAP_PRESETS.map((preset) => {
                  const active = dailyLimitSeconds === preset.seconds;
                  return (
                    <button
                      key={preset.seconds}
                      type="button"
                      disabled={updatingLimit}
                      aria-pressed={active}
                      onClick={() => void handleLimitChange(preset.seconds)}
                      className={`ss-segmented-item font-mono-tabular disabled:opacity-50 ${
                        active ? 'ss-segmented-item-active' : ''
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {!bothVerified ? (
            <div className="rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0 space-y-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-espresso)]">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--brand-coral-ink)]" />
                    Verified-only video swaps
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                    <span className="inline-flex items-center gap-1">
                      {selfVerified ? (
                        <BadgeCheck className="ss-role-icon-verified h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Lock className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span
                        className={
                          selfVerified
                            ? 'font-semibold text-[var(--brand-mint-ink)]'
                            : 'text-[var(--text-umber)]'
                        }
                      >
                        You: {selfVerified ? 'Verified' : 'Not verified'}
                      </span>
                    </span>
                    <span className="text-[var(--text-muted)]" aria-hidden="true">
                      ·
                    </span>
                    <span className="inline-flex min-w-0 items-center gap-1">
                      {partnerVerified ? (
                        <BadgeCheck className="ss-role-icon-verified h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Lock className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <span
                        className={`truncate ${
                          partnerVerified
                            ? 'font-semibold text-[var(--brand-mint-ink)]'
                            : 'text-[var(--text-umber)]'
                        }`}
                      >
                        {partnerName}: {partnerVerified ? 'Verified' : 'Pending verification'}
                      </span>
                    </span>
                  </div>
                </div>

                {!selfVerified && onOpenVerification && (
                  <button
                    type="button"
                    onClick={onOpenVerification}
                    className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
                  >
                    <Video className="h-3.5 w-3.5" />
                    Verify Now
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {showForm && (
                <form
                  onSubmit={handleSchedule}
                  className="min-w-0 space-y-3.5 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface)] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--lg-border)] pb-2.5">
                    <p className="text-xs font-semibold text-[var(--text-espresso)]">
                      Upload Private One-Time Lesson
                    </p>
                    <span className="text-[11px] font-medium text-[var(--brand-mint-ink)]">
                      Runs once · Mutual accept required
                    </span>
                  </div>

                  <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="min-w-0 sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-umber)]">
                        Lesson Topic
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={120}
                        value={topic}
                        onChange={(e) => setTopic(e.target.value)}
                        placeholder="e.g. React Hooks Live Walkthrough"
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-mint)]/45"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-umber)]">
                        Date
                      </label>
                      <input
                        type="date"
                        required
                        value={scheduledDate}
                        onChange={(e) => setScheduledDate(e.target.value)}
                        className="font-mono-tabular min-h-[40px] w-full min-w-0 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs text-[var(--text-espresso)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-mint)]/45"
                      />
                    </div>

                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-umber)]">
                        Start Time
                      </label>
                      <input
                        type="time"
                        required
                        value={startTime}
                        onChange={(e) => handleStartTimeChange(e.target.value)}
                        className="font-mono-tabular min-h-[40px] w-full min-w-0 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs text-[var(--text-espresso)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-mint)]/45"
                      />
                    </div>

                    <div className="min-w-0">
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-umber)]">
                        End Time
                      </label>
                      <input
                        type="time"
                        required
                        value={endTime}
                        onChange={(e) => setEndTime(e.target.value)}
                        className="font-mono-tabular min-h-[40px] w-full min-w-0 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs text-[var(--text-espresso)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-mint)]/45"
                      />
                    </div>

                    <div className="min-w-0 sm:col-span-2">
                      {windowError ? (
                        <p className="text-[11px] font-medium text-[var(--lg-danger-text)]">
                          {windowError}
                        </p>
                      ) : (
                        <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                          Schedule window: {startTime} – {endTime} ({computedDurationMinutes} min · runs only once)
                        </p>
                      )}
                    </div>

                    {/* Private Lesson Video Upload (replaces external links) */}
                    <div className="min-w-0 sm:col-span-2">
                      <label className="mb-1.5 block text-[11px] font-medium text-[var(--text-umber)]">
                        Lesson Video File (MP4 / WebM / MOV, max {sizeInfo.maxMb} MB)
                      </label>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v,.mkv"
                        onChange={handleVideoFileSelected}
                        className="hidden"
                      />

                      {uploadedVideo ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] px-3 py-2.5">
                          <div className="flex min-w-0 items-center gap-2">
                            <FileVideo className="h-4 w-4 shrink-0 text-[var(--lg-success-text)]" />
                            <span className="truncate text-xs font-semibold text-[var(--lg-success-text)]">
                              {uploadedVideo.filename}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={uploadingVideo || saving}
                            onClick={() => fileInputRef.current?.click()}
                            className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-full border border-[var(--lg-success-border)] bg-[var(--lg-surface)] px-3 py-1 text-[11px] font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-50"
                          >
                            Replace
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={uploadingVideo || saving}
                          onClick={() => fileInputRef.current?.click()}
                          className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--lg-input-border)] bg-[var(--lg-surface-subtle)] px-4 py-3 text-xs font-semibold text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] disabled:opacity-60"
                        >
                          <Upload className="h-4 w-4 text-[var(--brand-mint-ink)]" />
                          <span>
                            {uploadingVideo
                              ? `Uploading lesson video... ${uploadPct}%`
                              : 'Choose Lesson Video to Upload'}
                          </span>
                        </button>
                      )}

                      {uploadingVideo && (
                        <div className="mt-2 space-y-1">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
                            <div
                              className="h-full rounded-full bg-[#00D68F] transition-all duration-200"
                              style={{ width: `${uploadPct}%` }}
                            />
                          </div>
                          {uploadStats && (
                            <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              {formatUploadStatsLabel(uploadStats)}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[var(--text-umber)]">
                        Prep Notes (optional)
                      </label>
                      <textarea
                        rows={2}
                        maxLength={500}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Topics, steps, or goals to cover..."
                        className="w-full min-w-0 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-mint)]/45"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowForm(false)}
                      className="min-h-[38px] rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={saving || uploadingVideo || !uploadedVideo || Boolean(windowError)}
                      className="min-h-[38px] rounded-full bg-[var(--lg-cta-bg)] px-5 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50"
                    >
                      {saving ? 'Sending Invite...' : 'Accept & Send Lesson Invite'}
                    </button>
                  </div>
                </form>
              )}

              {/* Lessons List */}
              <div className="min-w-0 space-y-2.5">
                {lessons.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-6 text-center">
                    <Video className="mx-auto h-5 w-5 text-[var(--text-muted)]" />
                    <p className="mt-2 text-xs font-semibold text-[var(--text-espresso)]">
                      No scheduled video lessons yet
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-muted)]">
                      Upload a private lesson video, set its exact start &amp; end time, and send an invite. Both participants must tap Accept before it unlocks once during its window.
                    </p>
                  </div>
                ) : (
                  lessons.map((lesson) => {
                    const isBusy = busyLessonId === lesson.id;
                    const { startsAtMs: fallbackStart, endsAtMs: fallbackEnd, endTimeLabel } =
                      computeScheduledLessonWindowMs(
                        lesson.scheduledDate,
                        lesson.startTime,
                        lesson.durationMinutes
                      );
                    const startsAtMs = lesson.startsAtMs || fallbackStart;
                    const endsAtMs = lesson.endsAtMs || fallbackEnd;
                    const beforeStart = nowMs < startsAtMs;
                    const afterEnd = nowMs > endsAtMs;
                    const inWindow = !beforeStart && !afterEnd;
                    const acceptedBy = Array.isArray(lesson.acceptedBy) ? lesson.acceptedBy : [];
                    const playedBy = Array.isArray(lesson.videoPlayedBy) ? lesson.videoPlayedBy : [];
                    const iAccepted = acceptedBy.includes(myUid);
                    const alreadyPlayed = playedBy.includes(myUid);
                    const isActivelyPlaying = activePlaybackLessonId === lesson.id && inWindow;

                    const accentClass =
                      lesson.status === 'completed'
                        ? 'ss-lesson-completed'
                        : lesson.status === 'cancelled' || lesson.status === 'declined'
                        ? 'ss-lesson-cancelled'
                        : 'ss-lesson-scheduled';

                    const statusBadgeLabel =
                      lesson.status === 'pending_acceptance'
                        ? `Pending Accept (${acceptedBy.length}/2)`
                        : lesson.status === 'scheduled'
                        ? 'Confirmed'
                        : lesson.status;

                    return (
                      <div
                        key={lesson.id}
                        className={`ss-lesson-card ${accentClass} min-w-0 space-y-3 rounded-2xl p-3.5`}
                      >
                        <div className="flex min-w-0 flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-[var(--text-espresso)]">
                                {lesson.topic}
                              </span>
                              <span
                                className={`text-[10px] font-semibold uppercase tracking-wide ${
                                  lesson.status === 'completed'
                                    ? 'text-[var(--lg-success-text)]'
                                    : lesson.status === 'cancelled' || lesson.status === 'declined'
                                    ? 'text-[var(--lg-danger-text)]'
                                    : lesson.status === 'pending_acceptance'
                                    ? 'text-[var(--brand-coral-ink)]'
                                    : 'text-[var(--brand-mint-ink)]'
                                }`}
                              >
                                · {statusBadgeLabel}
                              </span>
                            </div>

                            <p className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--text-umber)]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3 text-[var(--text-muted)]" />
                                {lesson.scheduledDate} · {lesson.startTime}–{endTimeLabel}
                              </span>
                              <span className="text-[var(--text-muted)]" aria-hidden="true">
                                |
                              </span>
                              <span>{lesson.durationMinutes} min · Runs once</span>
                              <span className="text-[var(--text-muted)]" aria-hidden="true">
                                |
                              </span>
                              <span>
                                by {lesson.proposedBy === myUid ? 'You' : lesson.proposedByName}
                              </span>
                            </p>

                            {lesson.videoFilename && (
                              <p className="inline-flex max-w-full items-center gap-1 text-[11px] text-[var(--text-muted)]">
                                <FileVideo className="h-3 w-3 shrink-0" />
                                <span className="truncate">{lesson.videoFilename}</span>
                              </p>
                            )}

                            {lesson.notes && (
                              <p className="line-clamp-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
                                {lesson.notes}
                              </p>
                            )}
                          </div>

                          {/* Lesson Actions */}
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {lesson.status === 'pending_acceptance' && !iAccepted && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleRespond(lesson, 'accept')}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#00D68F] px-3.5 py-1 text-xs font-semibold text-[#041B16] transition-opacity hover:opacity-90 disabled:opacity-50"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  Accept
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleRespond(lesson, 'decline')}
                                  className="min-h-[36px] rounded-full border border-[var(--lg-border)] px-3.5 py-1 text-xs font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                >
                                  Decline
                                </button>
                              </>
                            )}

                            {lesson.status === 'pending_acceptance' && iAccepted && (
                              <>
                                <span className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-[11px] font-medium text-[var(--text-umber)]">
                                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                                  Waiting for {partnerName}
                                </span>
                                {lesson.proposedBy === myUid && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleStatus(lesson, 'cancelled')}
                                    className="min-h-[32px] rounded-full border border-[var(--lg-border)] px-3 py-1 text-[11px] font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                )}
                              </>
                            )}

                            {lesson.status === 'scheduled' && (
                              <>
                                {inWindow && !alreadyPlayed && lesson.videoUrl && !isActivelyPlaying && (
                                  <button
                                    type="button"
                                    onClick={() => setActivePlaybackLessonId(lesson.id)}
                                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#00D68F] px-3.5 py-1 text-xs font-semibold text-[#041B16] transition-opacity hover:opacity-90"
                                  >
                                    <Play className="h-3.5 w-3.5 fill-current" />
                                    Watch (Runs Once)
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatus(lesson, 'completed')}
                                  className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--lg-success-text)] transition-opacity hover:opacity-90 disabled:opacity-50"
                                >
                                  <Check className="h-3 w-3" />
                                  Done
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleStatus(lesson, 'cancelled')}
                                  className="min-h-[34px] rounded-full border border-[var(--lg-border)] px-3 py-1 text-[11px] font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Time Window / Run-Once Status & Active Player */}
                        {lesson.status === 'scheduled' && (
                          <div className="min-w-0">
                            {isActivelyPlaying && lesson.videoUrl ? (
                              <div className="space-y-2">
                                <div className="flex items-center justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-[var(--brand-mint-ink)]">
                                    One-time playback active · Ends at {endTimeLabel}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setActivePlaybackLessonId(null)}
                                    className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
                                  >
                                    Close Player
                                  </button>
                                </div>
                                <div className="overflow-hidden rounded-xl border border-[var(--lg-border)]">
                                  <ProtectedVideoPlayer
                                    src={lesson.videoUrl}
                                    title={lesson.topic}
                                    compact
                                    onFirstPlay={() => handleMarkFirstPlay(lesson)}
                                    onEnded={() => {
                                      handleMarkFirstPlay(lesson);
                                      setActivePlaybackLessonId(null);
                                      showToast(
                                        'Lesson finished. One-time playback has been used.',
                                        'info'
                                      );
                                    }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 rounded-xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-2 text-[11px] text-[var(--text-umber)]">
                                <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                                {beforeStart ? (
                                  <span>
                                    Locked until {lesson.scheduledDate} at {lesson.startTime} (starts in{' '}
                                    {formatCountdown(startsAtMs - nowMs)})
                                  </span>
                                ) : afterEnd ? (
                                  <span>
                                    Lesson window ended at {endTimeLabel}. Run-once access is closed.
                                  </span>
                                ) : alreadyPlayed ? (
                                  <span>
                                    One-time playback already used. This lesson runs only once.
                                  </span>
                                ) : lesson.videoUrl ? (
                                  <span className="font-medium text-[var(--brand-mint-ink)]">
                                    Live window open until {endTimeLabel}. Tap Watch (Runs Once) to begin.
                                  </span>
                                ) : (
                                  <span>Lesson window active ({lesson.startTime}–{endTimeLabel}).</span>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Sticky Modal Footer */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--lg-border)] px-4 py-3 sm:px-6">
          <p className="text-[11px] text-[var(--text-muted)]">
            Both members accept · Plays once inside scheduled window
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded-full border border-[var(--lg-border)] px-4 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
