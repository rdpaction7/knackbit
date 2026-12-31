export type TimeRange = [number, number];

export interface SavedLessonWatchState {
  ranges: TimeRange[];
  duration: number;
  lastPosition: number;
  readingSeconds: number;
  updatedAt: number;
}

export const MEDIA_COMPLETION_RATIO = 0.95;
export const SEEK_AHEAD_TOLERANCE_SEC = 2;

const STORAGE_PREFIX = 'ss_watch_v1:';

function buildKey(userId: string, courseId: string, lessonId: string): string {
  return `${STORAGE_PREFIX}${userId}:${courseId}:${lessonId}`;
}

export function mergeTimeRanges(ranges: TimeRange[], gapTolerance = 0.75): TimeRange[] {
  const clean = ranges
    .filter(([s, e]) => Number.isFinite(s) && Number.isFinite(e) && e > s)
    .map(([s, e]): TimeRange => [Math.max(0, s), Math.max(0, e)])
    .sort((a, b) => a[0] - b[0]);

  if (clean.length === 0) return [];

  const merged: TimeRange[] = [clean[0]];
  for (let i = 1; i < clean.length; i++) {
    const [start, end] = clean[i];
    const last = merged[merged.length - 1];
    if (start <= last[1] + gapTolerance) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

export function clampTimeRangesToDuration(ranges: TimeRange[], duration: number): TimeRange[] {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const clamped = ranges
    .map(([s, e]): TimeRange => [Math.max(0, Math.min(duration, s)), Math.max(0, Math.min(duration, e))])
    .filter(([s, e]) => e > s);
  return mergeTimeRanges(clamped);
}

export function sumTimeRanges(ranges: TimeRange[]): number {
  return ranges.reduce((acc, [s, e]) => acc + Math.max(0, e - s), 0);
}

/**
 * Returns the furthest point continuously reachable from 0 (with a tiny tolerance),
 * or the highest watched point overall.
 */
export function getMaxWatchedEnd(ranges: TimeRange[]): number {
  if (ranges.length === 0) return 0;
  let max = 0;
  for (const [, end] of ranges) {
    if (end > max) max = end;
  }
  return max;
}

export function computeWatchedRatio(ranges: TimeRange[], duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const clamped = clampTimeRangesToDuration(ranges, duration);
  const totalWatched = sumTimeRanges(clamped);
  return Math.max(0, Math.min(1, totalWatched / duration));
}

export function loadLessonWatchState(
  userId: string,
  courseId: string,
  lessonId: string
): SavedLessonWatchState {
  const empty: SavedLessonWatchState = {
    ranges: [],
    duration: 0,
    lastPosition: 0,
    readingSeconds: 0,
    updatedAt: 0,
  };
  if (typeof window === 'undefined' || !userId || !courseId || !lessonId) return empty;
  try {
    const raw = window.localStorage.getItem(buildKey(userId, courseId, lessonId));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<SavedLessonWatchState>;
    const ranges = Array.isArray(parsed.ranges)
      ? mergeTimeRanges(
          parsed.ranges
            .filter((r): r is [number, number] => Array.isArray(r) && r.length === 2)
            .map(([s, e]): TimeRange => [Number(s) || 0, Number(e) || 0])
        )
      : [];
    return {
      ranges,
      duration: Number.isFinite(parsed.duration) ? Math.max(0, Number(parsed.duration)) : 0,
      lastPosition: Number.isFinite(parsed.lastPosition) ? Math.max(0, Number(parsed.lastPosition)) : 0,
      readingSeconds: Number.isFinite(parsed.readingSeconds) ? Math.max(0, Number(parsed.readingSeconds)) : 0,
      updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : 0,
    };
  } catch {
    return empty;
  }
}

export function saveLessonWatchState(
  userId: string,
  courseId: string,
  lessonId: string,
  state: SavedLessonWatchState
): void {
  if (typeof window === 'undefined' || !userId || !courseId || !lessonId) return;
  try {
    window.localStorage.setItem(
      buildKey(userId, courseId, lessonId),
      JSON.stringify({
        ranges: mergeTimeRanges(state.ranges).map(([s, e]) => [
          Math.round(s * 10) / 10,
          Math.round(e * 10) / 10,
        ]),
        duration: Math.round((state.duration || 0) * 10) / 10,
        lastPosition: Math.round((state.lastPosition || 0) * 10) / 10,
        readingSeconds: Math.round((state.readingSeconds || 0) * 10) / 10,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function computeRequiredReadingSeconds(
  stageType: 'document' | 'image' | 'article',
  notesText: string
): number {
  const words = (notesText || '').trim().split(/\s+/).filter(Boolean).length;
  if (stageType === 'image') {
    return 15;
  }
  if (stageType === 'document') {
    return Math.min(45, Math.max(25, Math.ceil(words / 5) + 15));
  }
  // article
  return Math.min(60, Math.max(15, Math.ceil(words / 4)));
}
