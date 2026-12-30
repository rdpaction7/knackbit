import React, { useState } from 'react';
import {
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

  const handleLimitChange = async (seconds: number) => {
    setUpdatingLimit(true);
    try {
      await updateDailyVideoSwapLimit(myUid, seconds);
      showToast(`Daily video swap allowance set to ${Math.round((seconds / 3600) * 10) / 10}h/day.`, 'success');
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
    <div className="border-b border-[#E2D8C8] bg-[#F3EDE2]/45 px-5 py-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-[#8C6239]" />
          <span className="font-semibold text-[#231B15]">Scheduled Video Lessons</span>
          <span className="font-mono-tabular text-[#847566]">
            · {formatSwapQuotaDuration(remainingSeconds)} left today
          </span>
        </div>
        <div className="flex items-center gap-2">
          {bothVerified && !blocked && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-[#231B15] px-3 py-1 text-[11px] font-medium text-[#FAF7F2] hover:opacity-90"
            >
              <Plus className="h-3 w-3" />
              {showForm ? 'Close Form' : 'Schedule Lesson'}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scheduled lessons panel"
              className="rounded-full p-1 text-[#5E5044] hover:bg-[#E2D8C8]/50"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Daily 1–2h Quota Strip */}
      <div className="mt-3 flex flex-col gap-2 border-t border-[#E2D8C8]/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[#5E5044]">Daily video swap allowance (1–2h/day)</span>
            <span className="font-mono-tabular font-medium text-[#231B15]">
              {formatSwapQuotaDuration(usedSeconds)} / {formatSwapQuotaDuration(dailyLimitSeconds)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E2D8C8]">
            <div
              className="h-full rounded-full bg-[#00D68F] transition-all duration-300"
              style={{ width: `${usedPct}%` }}
            />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {DAILY_VIDEO_SWAP_PRESETS.map((preset) => {
            const active = dailyLimitSeconds === preset.seconds;
            return (
              <button
                key={preset.seconds}
                type="button"
                disabled={updatingLimit}
                onClick={() => void handleLimitChange(preset.seconds)}
                className={`rounded-md border px-2 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                  active
                    ? 'border-[#00D68F]/50 bg-[#00D68F]/15 text-[#231B15]'
                    : 'border-[#E2D8C8] text-[#847566] hover:text-[#231B15]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
      </div>

      {!bothVerified ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2D8C8]/70 pt-3 text-[#5E5044]">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#8C6239]" />
            {!selfVerified && !partnerVerified
              ? 'Both you and your swap partner must be verified SkillSwappers to schedule video lessons.'
              : !selfVerified
              ? 'Verify your SkillSwapper demo to unlock scheduled video lessons.'
              : `${partnerName} is not a verified SkillSwapper yet.`}
          </span>
          {!selfVerified && onOpenVerification && (
            <button
              type="button"
              onClick={onOpenVerification}
              className="rounded-full bg-[#231B15] px-3 py-1 text-[11px] font-medium text-[#FAF7F2] hover:opacity-90"
            >
              Verify Now
            </button>
          )}
        </div>
      ) : (
        <>
          {showForm && (
            <form
              onSubmit={handleSchedule}
              className="mt-3 space-y-2.5 border-t border-[#E2D8C8] pt-3"
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Lesson topic (e.g. React Hooks Live Walkthrough)"
                  className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none sm:col-span-2"
                />
                <input
                  type="date"
                  required
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  />
                  <select
                    aria-label="Lesson duration"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                  >
                    {DURATION_OPTIONS.map((opt) => (
                      <option key={opt.minutes} value={opt.minutes}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="url"
                  maxLength={500}
                  value={videoLink}
                  onChange={(e) => setVideoLink(e.target.value)}
                  placeholder="Optional https:// video call link"
                  className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none sm:col-span-2"
                />
                <textarea
                  rows={2}
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Notes or prep checklist (optional)..."
                  className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none sm:col-span-2"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="rounded-full border border-[#E2D8C8] px-3 py-1 text-[11px] font-medium text-[#5E5044]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-full bg-[#231B15] px-4 py-1 text-[11px] font-medium text-[#FAF7F2] hover:opacity-90 disabled:opacity-50"
                >
                  {saving ? 'Scheduling...' : 'Confirm Lesson'}
                </button>
              </div>
            </form>
          )}

          <div className="mt-3 max-h-48 divide-y divide-[#E2D8C8]/70 overflow-y-auto border-t border-[#E2D8C8]/70">
            {lessons.length === 0 ? (
              <p className="py-3 text-center text-[#847566]">
                No video lessons scheduled yet. Schedule a 1–2 hour live swap session above.
              </p>
            ) : (
              lessons.map((lesson) => {
                const isBusy = busyLessonId === lesson.id;
                const safeHref =
                  lesson.videoLink && /^https:\/\//i.test(lesson.videoLink)
                    ? lesson.videoLink
                    : '';
                return (
                  <div
                    key={lesson.id}
                    className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Video className="h-3.5 w-3.5 shrink-0 text-[#8C6239]" />
                        <span className="truncate font-semibold text-[#231B15]">
                          {lesson.topic}
                        </span>
                        <span
                          className={`text-[10px] font-semibold capitalize ${
                            lesson.status === 'completed'
                              ? 'text-[#4E5D42]'
                              : lesson.status === 'cancelled'
                              ? 'text-[#A1452C]'
                              : 'text-[#8C6239]'
                          }`}
                        >
                          · {lesson.status}
                        </span>
                      </div>
                      <p className="font-mono-tabular flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E5044]">
                        <Clock className="h-3 w-3 text-[#847566]" />
                        <span>
                          {lesson.scheduledDate} at {lesson.startTime} ({lesson.durationMinutes} min)
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>by {lesson.proposedBy === myUid ? 'You' : lesson.proposedByName}</span>
                      </p>
                      {lesson.notes && (
                        <p className="text-[11px] text-[#847566]">{lesson.notes}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      {safeHref && (
                        <a
                          href={safeHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-full border border-[#E2D8C8] px-2.5 py-1 text-[10px] font-medium text-[#231B15] hover:bg-[#FAF7F2]"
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
                            className="inline-flex items-center gap-1 rounded-full bg-[#4E5D42] px-2.5 py-1 text-[10px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                          >
                            <Check className="h-3 w-3" />
                            Done
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleStatus(lesson, 'cancelled')}
                            className="rounded-full border border-[#E2D8C8] px-2.5 py-1 text-[10px] font-medium text-[#A1452C] hover:bg-[#FDF3EF] disabled:opacity-50"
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
