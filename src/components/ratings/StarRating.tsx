import React, { useEffect, useMemo, useState } from 'react';
import { Star, Trash2 } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import {
  deleteRating,
  listRatingsForTarget,
  submitRating,
} from '@/src/services/firestoreService';
import { summarizeRatings } from '@/src/lib/ratingsAndQuota';
import type { Rating, RatingSummary, RatingTargetType } from '@/src/types';

const SCORE_LABELS: Record<number, string> = {
  1: 'Needs work',
  2: 'Fair',
  3: 'Good',
  4: 'Very good',
  5: 'Outstanding',
};

function formatReviewDate(raw?: unknown): string {
  if (!raw) return '';
  let dt: Date;
  if (raw instanceof Date) {
    dt = raw;
  } else if (typeof raw === 'string' || typeof raw === 'number') {
    dt = new Date(raw);
  } else if (typeof raw === 'object' && 'toDate' in raw && typeof (raw as { toDate?: () => Date }).toDate === 'function') {
    dt = (raw as { toDate: () => Date }).toDate();
  } else {
    return '';
  }
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

interface StarRatingBadgeProps {
  summary?: RatingSummary | null;
  showEmpty?: boolean;
  className?: string;
}

/**
 * Clean unboxed inline rating readout (zero-pill design).
 */
export function StarRatingBadge({
  summary,
  showEmpty = false,
  className = '',
}: StarRatingBadgeProps) {
  if (!summary || summary.count === 0) {
    if (!showEmpty) return null;
    return (
      <span className={`inline-flex items-center gap-1 text-xs text-[#847566] ${className}`}>
        <Star className="h-3 w-3" />
        No ratings yet
      </span>
    );
  }

  return (
    <span
      className={`font-mono-tabular inline-flex items-center gap-1 text-xs text-[#231B15] ${className}`}
      title={`${summary.average.toFixed(1)} out of 5 from ${summary.count} rating${summary.count === 1 ? '' : 's'}`}
    >
      <Star className="ss-star-fill h-3.5 w-3.5" />
      <span className="font-semibold">{summary.average.toFixed(1)}</span>
      <span className="text-[#847566]">({summary.count})</span>
    </span>
  );
}

interface RateTargetPanelProps {
  targetType: RatingTargetType;
  targetId: string;
  targetOwnerId: string;
  targetLabel: string;
  compact?: boolean;
  onUpdated?: (summary: RatingSummary) => void;
}

export function RateTargetPanel({
  targetType,
  targetId,
  targetOwnerId,
  targetLabel,
  compact = false,
  onUpdated,
}: RateTargetPanelProps) {
  const { user, profile, isDemo } = useAuth();
  const { showToast } = useToast();

  const [ratings, setRatings] = useState<Rating[]>([]);
  const [loading, setLoading] = useState(true);
  const [score, setScore] = useState(5);
  const [hoverScore, setHoverScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const isOwnTarget = Boolean(user && user.uid === targetOwnerId);
  const myExisting = user ? ratings.find((r) => r.raterId === user.uid) || null : null;
  const summary = useMemo(() => summarizeRatings(ratings), [ratings]);

  const distribution = useMemo(() => {
    const counts = new Map<number, number>([
      [5, 0],
      [4, 0],
      [3, 0],
      [2, 0],
      [1, 0],
    ]);
    for (const item of ratings) {
      const clamped = Math.min(5, Math.max(1, Math.round(item.score)));
      counts.set(clamped, (counts.get(clamped) || 0) + 1);
    }
    return [5, 4, 3, 2, 1].map((stars) => {
      const count = counts.get(stars) || 0;
      const pct = ratings.length > 0 ? Math.round((count / ratings.length) * 100) : 0;
      return { stars, count, pct };
    });
  }, [ratings]);

  const load = async () => {
    setLoading(true);
    try {
      const list = await listRatingsForTarget(targetType, targetId);
      setRatings(list);
      const mine = user ? list.find((r) => r.raterId === user.uid) : null;
      if (mine) {
        setScore(mine.score);
        setComment(mine.comment || '');
      }
      if (onUpdated) {
        onUpdated(summarizeRatings(list));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [targetType, targetId, user?.uid]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || isDemo) {
      showToast('Sign in to submit a rating.', 'error');
      return;
    }
    if (isOwnTarget) {
      showToast('You cannot rate your own listing or profile.', 'error');
      return;
    }
    setSaving(true);
    try {
      await submitRating({
        targetType,
        targetId,
        targetOwnerId,
        raterId: user.uid,
        raterName: profile?.displayName || user.displayName || 'Member',
        score,
        comment,
      });
      showToast(myExisting ? 'Rating updated.' : 'Rating submitted.', 'success');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save rating.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOwn = async () => {
    if (!myExisting) return;
    setSaving(true);
    try {
      await deleteRating(myExisting.id);
      setScore(5);
      setComment('');
      showToast('Rating removed.', 'info');
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to remove rating.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const displayScore = hoverScore ?? score;

  return (
    <div className={compact ? 'space-y-3.5' : 'space-y-4'}>
      {/* Summary Header with Distribution Bars */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-serif-display text-base font-semibold tracking-tight text-[#231B15]">
            Ratings for {targetLabel}
          </h3>
          {summary.count > 0 && (
            <span className="font-mono-tabular text-[11px] text-[#847566]">
              {summary.count} review{summary.count === 1 ? '' : 's'}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-3.5 sm:grid-cols-12 sm:items-center">
          <div className="flex items-center gap-3 sm:col-span-4 sm:flex-col sm:items-start sm:gap-1 sm:border-r sm:border-[#E2D8C8]/75 sm:pr-3">
            <span className="font-mono-tabular text-3xl font-semibold leading-none tracking-tight text-[#231B15]">
              {summary.count > 0 ? summary.average.toFixed(1) : '—'}
            </span>
            <div className="space-y-0.5">
              <div className="flex items-center gap-0.5" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((value) => (
                  <Star
                    key={value}
                    className={`h-3.5 w-3.5 ${
                      summary.count > 0 && value <= Math.round(summary.average)
                        ? 'ss-star-fill'
                        : 'text-[#847566]/45'
                    }`}
                  />
                ))}
              </div>
              <p className="text-[11px] text-[#847566]">
                {summary.count > 0 ? 'Average score' : 'No ratings yet'}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 sm:col-span-8">
            {distribution.map((row) => (
              <div key={row.stars} className="flex items-center gap-2 text-[11px]">
                <span className="font-mono-tabular flex w-6 shrink-0 items-center justify-end gap-0.5 text-[#5E5044]">
                  {row.stars}
                  <Star className="ss-star-fill h-2.5 w-2.5" />
                </span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E2D8C8]">
                  <div
                    className="ss-rate-bar-fill h-full rounded-full transition-all duration-300"
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
                <span className="font-mono-tabular w-6 shrink-0 text-right text-[#847566]">
                  {row.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Submission Form */}
      {user && !isDemo && !isOwnTarget ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-3 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Select star rating">
              {[1, 2, 3, 4, 5].map((value) => {
                const active = value <= displayScore;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={score === value}
                    aria-label={`${value} star${value === 1 ? '' : 's'}`}
                    onMouseEnter={() => setHoverScore(value)}
                    onMouseLeave={() => setHoverScore(null)}
                    onClick={() => setScore(value)}
                    className="rounded-md p-1 transition-transform hover:scale-110 focus:outline-none"
                  >
                    <Star
                      className={`h-5 w-5 transition-colors ${
                        active ? 'ss-star-fill' : 'text-[#847566]/60'
                      }`}
                    />
                  </button>
                );
              })}
              <span className="ml-2 text-xs font-semibold text-[#231B15]">
                {SCORE_LABELS[displayScore]}
              </span>
              <span className="font-mono-tabular text-[11px] text-[#847566]">
                ({displayScore}/5)
              </span>
            </div>

            {myExisting && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDeleteOwn()}
                className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[#A1452C] transition-colors hover:bg-[#FDF3EF] disabled:opacity-50"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>

          <textarea
            rows={2}
            maxLength={500}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share what went well or what learners should know (optional)..."
            className="w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-tabular text-[10px] text-[#847566]">
              {comment.length}/500
            </span>
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-semibold text-[#FAF7F2] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving...' : myExisting ? 'Update Rating' : 'Submit Rating'}
            </button>
          </div>
        </form>
      ) : isOwnTarget ? (
        <p className="rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-[#847566]">
          You cannot rate your own listing, course, or profile.
        </p>
      ) : (
        <p className="rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-xs text-[#847566]">
          Sign in to leave a rating.
        </p>
      )}

      {/* Review List */}
      {loading ? (
        <div className="space-y-2.5 py-1">
          {[1, 2].map((n) => (
            <div key={n} className="flex items-start gap-2.5">
              <div className="h-7 w-7 animate-pulse rounded-full bg-[#E2D8C8]" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3 w-28 animate-pulse rounded bg-[#E2D8C8]" />
                <div className="h-3 w-full animate-pulse rounded bg-[#F3EDE2]" />
              </div>
            </div>
          ))}
        </div>
      ) : ratings.length === 0 ? (
        <p className="py-3 text-center text-xs text-[#847566]">
          No written reviews yet. Be the first to leave feedback.
        </p>
      ) : (
        <div className="max-h-56 divide-y divide-[#E2D8C8]/75 overflow-y-auto pr-1">
          {ratings.map((item) => {
            const dateLabel = formatReviewDate(item.updatedAt || item.createdAt);
            return (
              <div key={item.id} className="flex items-start gap-2.5 py-3 text-xs">
                <MemberAvatar
                  name={item.raterName}
                  seed={item.raterId}
                  size={28}
                  interactive={false}
                  className="mt-0.5 shrink-0 ring-1 ring-[#E2D8C8]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate font-semibold text-[#231B15]">
                        {item.raterName}
                      </span>
                      {dateLabel && (
                        <span className="font-mono-tabular shrink-0 text-[10px] text-[#847566]">
                          · {dateLabel}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5" aria-label={`${item.score} out of 5 stars`}>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={`h-3 w-3 ${
                            n <= item.score ? 'ss-star-fill' : 'text-[#847566]/40'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  {item.comment && (
                    <p className="mt-1 break-words leading-relaxed text-[#5E5044]">
                      {item.comment}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
