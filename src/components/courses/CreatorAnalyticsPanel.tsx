import React, { useEffect, useState } from 'react';
import { ChevronDown, RefreshCw, Star } from 'lucide-react';
import { loadCreatorAnalytics, type CreatorAnalyticsData } from '@/src/services/growthService';
import type { Course } from '@/src/types';

interface CreatorAnalyticsPanelProps {
  creatorId: string;
  creatorCourses: Course[];
}

export function CreatorAnalyticsPanel({ creatorId, creatorCourses }: CreatorAnalyticsPanelProps) {
  const [data, setData] = useState<CreatorAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('');

  const fetchAnalytics = async () => {
    setLoading(true);
    try {
      const res = await loadCreatorAnalytics(creatorId, creatorCourses);
      setData(res);
      if (res.courses.length > 0 && !res.courses.some((c) => c.courseId === selectedCourseId)) {
        setSelectedCourseId(res.courses[0].courseId);
      }
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatorId, creatorCourses.length]);

  if (loading) {
    return (
      <div className="mt-8 space-y-8">
        <div className="grid grid-cols-2 gap-6 border-y border-[var(--lg-border)] py-7 sm:grid-cols-3 lg:grid-cols-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="space-y-2">
              <div className="h-3 w-16 animate-pulse rounded bg-[var(--lg-surface-subtle)]" />
              <div className="h-8 w-20 animate-pulse rounded bg-[var(--lg-surface-subtle)]" />
            </div>
          ))}
        </div>
        <div className="h-44 animate-pulse rounded-2xl bg-[var(--lg-surface-subtle)]" />
      </div>
    );
  }

  if (!data || creatorCourses.length === 0) {
    return (
      <div className="mt-10 border-t border-[var(--lg-border)] py-14 text-center">
        <p className="font-serif-display text-2xl font-semibold text-[var(--text-espresso)]">
          No analytics yet
        </p>
        <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
          Publish your first course to track enrollments, SkillCoins earned, lesson drop-off points, followers, and learner reviews.
        </p>
      </div>
    );
  }

  const activeCourse =
    data.courses.find((c) => c.courseId === selectedCourseId) || data.courses[0];

  const metrics = [
    { label: 'Enrollments', value: String(data.totalEnrollments), note: 'Total students' },
    { label: 'Earned', value: `${data.totalRevenueCoins}`, suffix: 'SC', note: 'Course sales' },
    { label: 'Completion', value: `${data.avgCompletionRate}%`, note: 'Avg progress' },
    {
      label: 'Avg rating',
      value: data.totalRatings > 0 ? data.avgRating.toFixed(1) : '—',
      note: data.totalRatings > 0 ? `${data.totalRatings} reviews` : 'No reviews yet',
    },
    { label: 'Followers', value: String(data.followersCount), note: 'Creator audience' },
    { label: 'Waitlist', value: String(data.waitlistCount), note: 'Notify signups' },
  ];

  return (
    <div className="mt-8 space-y-12">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif-display text-2xl font-semibold tracking-tight text-[var(--text-espresso)]">
            Performance overview
          </h2>
          <p className="mt-1 text-sm text-[var(--text-umber)]">
            Enrollments, revenue, and lesson-by-lesson completion across your catalog.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchAnalytics()}
          className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Open Hairline Metric Strip (matches WalletRewardsPage) */}
      <section className="grid grid-cols-2 gap-x-6 gap-y-6 border-y border-[var(--lg-border)] py-7 sm:grid-cols-3 lg:grid-cols-6">
        {metrics.map((m) => (
          <div key={m.label} className="min-w-0">
            <p className="text-xs text-[var(--text-muted)]">{m.label}</p>
            <p className="font-mono-tabular mt-2 text-3xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)]">
              {m.value}
              {m.suffix && (
                <span className="ml-1 text-sm font-normal tracking-normal text-[var(--brand-mint-ink)]">
                  {m.suffix}
                </span>
              )}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">{m.note}</p>
          </div>
        ))}
      </section>

      {/* Lesson Completion & Drop-Off */}
      <section className="space-y-6 border-b border-[var(--lg-border)] pb-12">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h3 className="font-serif-display text-xl font-semibold text-[var(--text-espresso)]">
              Lesson drop-off
            </h3>
            <p className="mt-1 text-sm text-[var(--text-umber)]">
              Share of enrolled learners who finished each lesson.
            </p>
          </div>

          <div className="relative w-full sm:w-auto sm:min-w-[260px]">
            <select
              aria-label="Select course for retention chart"
              value={activeCourse?.courseId || ''}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="min-h-[42px] w-full appearance-none rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] py-2 pl-4 pr-10 text-sm font-medium text-[var(--text-espresso)] focus:outline-none"
            >
              {data.courses.map((c) => (
                <option key={c.courseId} value={c.courseId}>
                  {c.title}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          </div>
        </div>

        {activeCourse && (
          <div className="space-y-6">
            {/* Unboxed Summary Metadata */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--text-umber)]">
              <span className="font-mono-tabular">{activeCourse.enrollmentsCount} enrolled</span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
              <span className="font-mono-tabular">{activeCourse.revenueCoins} SC earned</span>
              <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
              <span className="font-mono-tabular">{activeCourse.avgCompletionRate}% avg completion</span>
              {activeCourse.lowestRetentionLesson && (
                <>
                  <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                  <span className="font-medium text-[var(--brand-coral-ink)]">
                    Lowest: Lesson {activeCourse.lowestRetentionLesson.order} ({activeCourse.lowestRetentionLesson.completionRate}%)
                  </span>
                </>
              )}
            </div>

            {activeCourse.lessons.length === 0 ? (
              <p className="py-4 text-sm text-[var(--text-muted)]">
                No lessons published for this course yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--lg-border)]">
                {activeCourse.lessons.map((lesson) => {
                  const isLowest =
                    activeCourse.lowestRetentionLesson?.lessonId === lesson.lessonId;
                  return (
                    <div
                      key={lesson.lessonId}
                      className="grid grid-cols-1 gap-2 py-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1.5fr)_120px] sm:items-center sm:gap-6"
                    >
                      <div className="flex min-w-0 items-baseline gap-2.5">
                        <span className="font-mono-tabular w-6 shrink-0 text-xs text-[var(--text-muted)]">
                          {String(lesson.order).padStart(2, '0')}
                        </span>
                        <span className="truncate text-sm font-medium text-[var(--text-espresso)]">
                          {lesson.title}
                        </span>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--lg-surface-subtle)]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.max(
                              lesson.completionRate,
                              lesson.completedCount > 0 ? 3 : 0
                            )}%`,
                            backgroundColor: isLowest ? 'var(--brand-coral)' : 'var(--brand-mint)',
                          }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs sm:justify-end">
                        <span className="font-mono-tabular font-semibold text-[var(--text-espresso)]">
                          {lesson.completionRate}%
                        </span>
                        <span className="font-mono-tabular text-[var(--text-muted)]">
                          {lesson.completedCount} done
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recent Ratings Feed */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-serif-display text-xl font-semibold text-[var(--text-espresso)]">
            Recent ratings
          </h3>
          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
            {data.recentRatings.length} shown
          </span>
        </div>

        {data.recentRatings.length === 0 ? (
          <p className="py-6 text-sm text-[var(--text-muted)]">
            Ratings will appear here as learners review your courses.
          </p>
        ) : (
          <div className="divide-y divide-[var(--lg-border)] border-t border-[var(--lg-border)]">
            {data.recentRatings.map((r) => (
              <div
                key={r.id}
                className="flex flex-col justify-between gap-2 py-5 sm:flex-row sm:items-start"
              >
                <div className="min-w-0 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-[var(--text-espresso)]">
                      {r.raterName || 'Learner'}
                    </span>
                    <span aria-hidden="true" className="text-[var(--text-muted)]">·</span>
                    <span className="truncate text-[var(--text-umber)]">{r.courseTitle}</span>
                  </div>
                  {r.comment && (
                    <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-umber)]">
                      {r.comment}
                    </p>
                  )}
                </div>
                <span className="font-mono-tabular inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[var(--text-espresso)]">
                  <Star className="ss-star-fill h-3.5 w-3.5" />
                  {Number(r.score || 0).toFixed(1)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
