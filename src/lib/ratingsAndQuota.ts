import type { Rating, RatingSummary, RatingTargetType, VideoSwapQuota } from '@/src/types';

export const MIN_DAILY_VIDEO_SWAP_SECONDS = 3600;
export const MAX_DAILY_VIDEO_SWAP_SECONDS = 86400; // 24 hours / day (no 1-2h restriction)
export const DEFAULT_DAILY_VIDEO_SWAP_SECONDS = 86400;

export const DAILY_VIDEO_SWAP_PRESETS = [
  { seconds: 3600, label: '1h / day' },
  { seconds: 5400, label: '1.5h / day' },
  { seconds: 7200, label: '2h / day' },
  { seconds: 86400, label: 'Unlimited' },
] as const;

export function getTodayUtcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function clampDailyVideoLimitSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return DEFAULT_DAILY_VIDEO_SWAP_SECONDS;
  return Math.max(
    MIN_DAILY_VIDEO_SWAP_SECONDS,
    Math.min(MAX_DAILY_VIDEO_SWAP_SECONDS, Math.round(seconds))
  );
}

export function computeRemainingSwapSeconds(
  quota: Pick<VideoSwapQuota, 'dailyLimitSeconds' | 'secondsUsed'> | null | undefined
): number {
  if (!quota) return DEFAULT_DAILY_VIDEO_SWAP_SECONDS;
  const limit = clampDailyVideoLimitSeconds(quota.dailyLimitSeconds);
  const used = Math.max(0, Math.round(Number(quota.secondsUsed || 0)));
  return Math.max(0, limit - used);
}

export function formatSwapQuotaDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function makeRatingTargetKey(targetType: RatingTargetType, targetId: string): string {
  return `${targetType}:${targetId}`;
}

export function summarizeRatings(ratings: Pick<Rating, 'score'>[]): RatingSummary {
  const breakdown: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  let sum = 0;
  let validCount = 0;
  for (const r of ratings) {
    const score = Math.round(Number(r.score));
    if (score >= 1 && score <= 5) {
      breakdown[score - 1] += 1;
      sum += score;
      validCount += 1;
    }
  }
  return {
    average: validCount > 0 ? Math.round((sum / validCount) * 10) / 10 : 0,
    count: validCount,
    breakdown,
  };
}

export function buildRatingSummaryMap(ratings: Rating[]): Map<string, RatingSummary> {
  const grouped = new Map<string, Rating[]>();
  for (const r of ratings) {
    const key = makeRatingTargetKey(r.targetType, r.targetId);
    const list = grouped.get(key);
    if (list) list.push(r);
    else grouped.set(key, [r]);
  }
  const out = new Map<string, RatingSummary>();
  for (const [key, list] of grouped.entries()) {
    out.set(key, summarizeRatings(list));
  }
  return out;
}
