import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRatingSummaryMap,
  clampDailyVideoLimitSeconds,
  computeRemainingSwapSeconds,
  DEFAULT_DAILY_VIDEO_SWAP_SECONDS,
  formatSwapQuotaDuration,
  makeRatingTargetKey,
  MAX_DAILY_VIDEO_SWAP_SECONDS,
  MIN_DAILY_VIDEO_SWAP_SECONDS,
  summarizeRatings,
} from '../ratingsAndQuota.ts';

test('clampDailyVideoLimitSeconds enforces minimum floor up to 24h', () => {
  assert.equal(clampDailyVideoLimitSeconds(0), MIN_DAILY_VIDEO_SWAP_SECONDS);
  assert.equal(clampDailyVideoLimitSeconds(1800), MIN_DAILY_VIDEO_SWAP_SECONDS);
  assert.equal(clampDailyVideoLimitSeconds(3600), 3600);
  assert.equal(clampDailyVideoLimitSeconds(5400), 5400);
  assert.equal(clampDailyVideoLimitSeconds(7200), 7200);
  assert.equal(clampDailyVideoLimitSeconds(99999), MAX_DAILY_VIDEO_SWAP_SECONDS);
  assert.equal(clampDailyVideoLimitSeconds(Number.NaN), DEFAULT_DAILY_VIDEO_SWAP_SECONDS);
});

test('computeRemainingSwapSeconds returns clamped remaining time', () => {
  assert.equal(computeRemainingSwapSeconds(null), DEFAULT_DAILY_VIDEO_SWAP_SECONDS);
  assert.equal(
    computeRemainingSwapSeconds({ dailyLimitSeconds: 7200, secondsUsed: 1800 }),
    5400
  );
  assert.equal(
    computeRemainingSwapSeconds({ dailyLimitSeconds: 3600, secondsUsed: 4000 }),
    0
  );
  assert.equal(
    computeRemainingSwapSeconds({ dailyLimitSeconds: 99999, secondsUsed: 3600 }),
    82800
  );
});

test('formatSwapQuotaDuration formats hours, minutes, and seconds clearly', () => {
  assert.equal(formatSwapQuotaDuration(0), '0s');
  assert.equal(formatSwapQuotaDuration(45), '45s');
  assert.equal(formatSwapQuotaDuration(125), '2m 05s');
  assert.equal(formatSwapQuotaDuration(3600), '1h 00m');
  assert.equal(formatSwapQuotaDuration(5400), '1h 30m');
  assert.equal(formatSwapQuotaDuration(7200), '2h 00m');
});

test('summarizeRatings ignores invalid scores and calculates rounded average and breakdown', () => {
  const empty = summarizeRatings([]);
  assert.equal(empty.average, 0);
  assert.equal(empty.count, 0);
  assert.deepEqual(empty.breakdown, [0, 0, 0, 0, 0]);

  const summary = summarizeRatings([
    { score: 5 },
    { score: 5 },
    { score: 4 },
    { score: 2 },
    { score: 0 }, // ignored
    { score: 6 }, // ignored
  ]);
  assert.equal(summary.count, 4);
  assert.equal(summary.average, 4);
  assert.deepEqual(summary.breakdown, [0, 1, 0, 1, 2]);
});

test('buildRatingSummaryMap groups ratings by targetType and targetId', () => {
  const map = buildRatingSummaryMap([
    {
      id: 'course_c1_u1',
      targetType: 'course',
      targetId: 'c1',
      targetOwnerId: 'owner1',
      raterId: 'u1',
      raterName: 'Alex',
      score: 5,
      comment: 'Great',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'course_c1_u2',
      targetType: 'course',
      targetId: 'c1',
      targetOwnerId: 'owner1',
      raterId: 'u2',
      raterName: 'Sam',
      score: 4,
      comment: 'Solid',
      createdAt: null,
      updatedAt: null,
    },
    {
      id: 'user_u1_u2',
      targetType: 'user',
      targetId: 'u1',
      targetOwnerId: 'u1',
      raterId: 'u2',
      raterName: 'Sam',
      score: 3,
      comment: 'Good swap',
      createdAt: null,
      updatedAt: null,
    },
  ]);

  assert.deepEqual(map.get(makeRatingTargetKey('course', 'c1')), {
    average: 4.5,
    count: 2,
    breakdown: [0, 0, 0, 1, 1],
  });
  assert.deepEqual(map.get(makeRatingTargetKey('user', 'u1')), {
    average: 3,
    count: 1,
    breakdown: [0, 0, 1, 0, 0],
  });
});
