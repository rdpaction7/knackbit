import React, { useState } from 'react';
import {
  BadgeCheck,
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  Lock,
  Plus,
  Video,
  X,
} from 'lucide-react';
import { useToast } from '@/src/components/ui/Toast';
import {
  createScheduledVideoLesson,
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
  onClose?: () => void;
}

const DURATION_OPTIONS = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hr' },
  { minutes: 90, label: '1.5 hrs' },
  { minutes: 120, label: '2 hrs' },
] as const;

export function ScheduledLessonsPanel({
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

  const [showForm, setShowForm] = useState(false);
  const [topic, setTopic] = useState('');
  const [scheduledDate, setScheduledDate] = useState(getTodayUtcDateKey());
  const [startTime, setStartTime] = useState('18:00');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [videoLink, setVideoLink] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingLimit, setUpdatingLimit] = useState(false);
  const [busyLessonId, setBusyLessonId] = useState<string | null>(null);

  const remainingSeconds = computeRemainingSwapSeconds(quota);
  const dailyLimitSeconds = quota?.dailyLimitSeconds ?? 3600;
  const usedSeconds = quota?.secondsUsed ?? 0;
  const usedPct = Math.min(100, Math.round((usedSeconds / Math.max(1, dailyLimitSeconds)) * 100));
  const quotaNearFull = usedPct >= 85;
  const upcomingCount = lessons.filter((l) => l.status === 'scheduled').length;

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
    if (!bothVerified || blocked || saving) return;
    if (scheduledDate === getTodayUtcDateKey() && durationMinutes * 60 > remainingSeconds) {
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
        durationMinutes,
        videoLink,
      });
      showToast('Video lesson scheduled and shared in chat.', 'success');
      setTopic('');
      setVideoLink('');
      setNotes('');
      setShowForm(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to schedule lesson.', 'error');
    } finally {
      setSaving(false);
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

  return (
    <div className="border-b border-[#E2D8C8] bg-[#F3EDE2]/45 px-4 py-4 text-xs sm:px-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFFDF9] text-[var(--brand-mint-ink)] ring-1 ring-[#E2D8C8]">
            <CalendarClock className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-[#231B15]">
              Scheduled Video Lessons
            </p>
            <p className="font-mono-tabular text-[11px] text-[#847566]">
              {upcomingCount} upcoming · {formatSwapQuotaDuration(remainingSeconds)} remaining today
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {bothVerified && !blocked && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#231B15] px-3.5 py-1 text-[11px] font-semibold text-[#FAF7F2] transition-opacity hover:opacity-90"
            >
              {showForm ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
              {showForm ? 'Close Form' : 'Schedule Lesson'}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scheduled lessons panel"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[#5E5044] transition-colors hover:bg-[#E2D8C8]/60 hover:text-[#231B15]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Daily 1–2h Quota Card */}
      <div className="mt-3.5 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#231B15]">
                Daily Video Swap Allowance
              </span>
              <span className="font-mono-tabular text-[11px] text-[#5E5044]">
                <strong className="text-[#231B15]">{formatSwapQuotaDuration(usedSeconds)}</strong>
                {' / '}
                {formatSwapQuotaDuration(dailyLimitSeconds)} used
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2D8C8]">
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
        <div className="mt-3 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3.5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="space-y-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#231B15]">
                <Lock className="h-3.5 w-3.5 text-[#8C6239]" />
                Verified-only video swaps
              </p>
              <div className="flex flex-wrap items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1">
                  {selfVerified ? (
                    <BadgeCheck className="ss-role-icon-verified h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3 w-3 text-[#847566]" />
                  )}
                  <span className={selfVerified ? 'font-semibold text-[var(--brand-mint-ink)]' : 'text-[#5E5044]'}>
                    You: {selfVerified ? 'Verified' : 'Not verified'}
                  </span>
                </span>
                <span className="text-[#847566]" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  {partnerVerified ? (
                    <BadgeCheck className="ss-role-icon-verified h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3 w-3 text-[#847566]" />
                  )}
                  <span className={partnerVerified ? 'font-semibold text-[var(--brand-mint-ink)]' : 'text-[#5E5044]'}>
                    {partnerName}: {partnerVerified ? 'Verified' : 'Pending verification'}
                  </span>
                </span>
              </div>
            </div>

            {!selfVerified && onOpenVerification && (
              <button
                type="button"
                onClick={onOpenVerification}
                className="inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#231B15] px-4 py-1.5 text-[11px] font-semibold text-[#FAF7F2] transition-opacity hover:opacity-90"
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
              className="mt-3 space-y-3 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3.5"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[#5E5044]">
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
                    className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#5E5044]">
                    Date
                  </label>
                  <input
                    type="date"
                    required
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="font-mono-tabular w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#5E5044]">
                      Start Time
                    </label>
                    <input
                      type="time"
                      required
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="font-mono-tabular w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-2 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#5E5044]">
                      Duration
                    </label>
                    <select
                      aria-label="Lesson duration"
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(Number(e.target.value))}
                      className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-2 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                    >
                      {DURATION_OPTIONS.map((opt) => (
                        <option key={opt.minutes} value={opt.minutes}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[#5E5044]">
                    Video Call Link (optional https://)
                  </label>
                  <input
                    type="url"
                    maxLength={500}
                    value={videoLink}
                    onChange={(e) => setVideoLink(e.target.value)}
                    placeholder="https://meet.jit.si/..."
                    className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-[#5E5044]">
                    Prep Notes (optional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Topics, files, or goals to cover..."
                    className="w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="min-h-[34px] rounded-full border border-[#E2D8C8] px-3.5 py-1 text-[11px] font-medium text-[#5E5044] hover:text-[#231B15]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[34px] rounded-full bg-[#231B15] px-4 py-1 text-[11px] font-semibold text-[#FAF7F2] hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Scheduling...' : 'Confirm Lesson'}
                </button>
              </div>
            </form>
          )}

          {/* Lessons List */}
          <div className="mt-3 max-h-56 space-y-2 overflow-y-auto pr-0.5">
            {lessons.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#E2D8C8] bg-[#FFFDF9]/70 px-4 py-5 text-center">
                <Video className="mx-auto h-5 w-5 text-[#847566]" />
                <p className="mt-1.5 text-xs font-medium text-[#231B15]">
                  No video lessons scheduled yet
                </p>
                <p className="mt-0.5 text-[11px] text-[#847566]">
                  Book a 30 min to 2 hr live swap session above to coordinate with {partnerName}.
                </p>
              </div>
            ) : (
              lessons.map((lesson) => {
                const isBusy = busyLessonId === lesson.id;
                const safeHref =
                  lesson.videoLink && /^https:\/\//i.test(lesson.videoLink)
                    ? lesson.videoLink
                    : '';
                const accentClass =
                  lesson.status === 'completed'
                    ? 'ss-lesson-completed'
                    : lesson.status === 'cancelled'
                    ? 'ss-lesson-cancelled'
                    : 'ss-lesson-scheduled';
                return (
                  <div
                    key={lesson.id}
                    className={`ss-lesson-card ${accentClass} flex flex-col gap-2.5 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-[#231B15]">
                          {lesson.topic}
                        </span>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide ${
                            lesson.status === 'completed'
                              ? 'text-[#4E5D42]'
                              : lesson.status === 'cancelled'
                              ? 'text-[#A1452C]'
                              : 'text-[var(--brand-mint-ink)]'
                          }`}
                        >
                          · {lesson.status}
                        </span>
                      </div>
                      <p className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5E5044]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#847566]" />
                          {lesson.scheduledDate} · {lesson.startTime}
                        </span>
                        <span className="text-[#847566]" aria-hidden="true">|</span>
                        <span>{lesson.durationMinutes} min</span>
                        <span className="text-[#847566]" aria-hidden="true">|</span>
                        <span>by {lesson.proposedBy === myUid ? 'You' : lesson.proposedByName}</span>
                      </p>
                      {lesson.notes && (
                        <p className="line-clamp-2 text-[11px] leading-relaxed text-[#847566]">
                          {lesson.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {safeHref && (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[30px] items-center gap-1 rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1 text-[11px] font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Join
                        </a>
                      )}
                      {lesson.status === 'scheduled' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStatus(lesson, 'completed')}
                            className="inline-flex min-h-[30px] items-center gap-1 rounded-full bg-[#4E5D42] px-3 py-1 text-[11px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            Done
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStatus(lesson, 'cancelled')}
                            className="min-h-[30px] rounded-full border border-[#E2D8C8] px-3 py-1 text-[11px] font-medium text-[#A1452C] transition-colors hover:bg-[#FDF3EF] disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </div>
  );
}
