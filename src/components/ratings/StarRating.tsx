import React, { useEffect, useState } from 'react';
import { Star, Trash2 } from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import {
  deleteRating,
  listRatingsForTarget,
  submitRating,
} from '@/src/services/firestoreService';
import { summarizeRatings } from '@/src/lib/ratingsAndQuota';
import type { Rating, RatingSummary, RatingTargetType } from '@/src/types';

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
      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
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
  const summary = summarizeRatings(ratings);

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
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#231B15]">
          Ratings for {targetLabel}
        </h3>
        <StarRatingBadge summary={summary} showEmpty />
      </div>

      {user && !isDemo && !isOwnTarget ? (
        <form
          onSubmit={handleSubmit}
          className="space-y-2.5 border-y border-[#E2D8C8] py-3"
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
                    className="rounded p-0.5 transition-transform hover:scale-110 focus:outline-none"
                  >
                    <Star
                      className={`h-5 w-5 ${
                        active ? 'fill-amber-400 text-amber-400' : 'text-[#847566]'
                      }`}
                    />
                  </button>
                );
              })}
              <span className="font-mono-tabular ml-2 text-xs text-[#5E5044]">
                {score}/5
              </span>
            </div>

            {myExisting && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDeleteOwn()}
                className="inline-flex items-center gap-1 text-xs text-[#A1452C] hover:underline disabled:opacity-50"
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
            placeholder="Share a concise note about your experience (optional)..."
            className="w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs text-[#231B15] placeholder:text-[#847566] focus:border-[#8C6239] focus:outline-none"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {saving ? 'Saving...' : myExisting ? 'Update Rating' : 'Submit Rating'}
            </button>
          </div>
        </form>
      ) : isOwnTarget ? (
        <p className="border-y border-[#E2D8C8] py-2.5 text-xs text-[#847566]">
          You cannot rate your own listing, course, or profile.
        </p>
      ) : (
        <p className="border-y border-[#E2D8C8] py-2.5 text-xs text-[#847566]">
          Sign in to leave a rating.
        </p>
      )}

      {loading ? (
        <p className="text-xs text-[#847566]">Loading reviews...</p>
      ) : ratings.length === 0 ? (
        <p className="text-xs text-[#847566]">No written reviews yet.</p>
      ) : (
        <div className="max-h-52 divide-y divide-[#E2D8C8]/70 overflow-y-auto pr-1">
          {ratings.map((item) => (
            <div key={item.id} className="py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[#231B15]">{item.raterName}</span>
                <span className="font-mono-tabular inline-flex items-center gap-0.5 text-[#5E5044]">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {item.score}.0
                </span>
              </div>
              {item.comment && (
                <p className="mt-1 leading-relaxed text-[#5E5044]">{item.comment}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
