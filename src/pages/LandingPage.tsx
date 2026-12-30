import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, ArrowRight, ArrowUpRight } from 'lucide-react';
import { downloadSkillSwapApk, isInsideAndroidAppWrapper } from '@/src/lib/apkDownload';
import { useToast } from '@/src/components/ui/Toast';
import { GENERATED_IMAGES, SHOWCASE_PROFILES } from '@/src/lib/constants';
import { FEATURED_EMBEDDED_COURSES } from '@/src/lib/featuredCoursesPreview';
import { isEmbeddedCourseId } from '@/src/lib/embeddedCourses';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { SkillSwapMark, SkillSwapRibbon } from '@/src/components/ui/BrandMark';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';
import type { AppPage } from '@/src/components/layout/TopNav';
import type { Course } from '@/src/types';

interface LandingPageProps {
  courses: Course[];
  onNavigate: (page: AppPage) => void;
  onSelectCourse: (course: Course) => void;
  onOpenAuth: () => void;
  onEnterDemo: () => void;
  onOpenApkPopup?: () => void;
  isSignedIn: boolean;
}

export function LandingPage({
  courses,
  onNavigate,
  onSelectCourse,
  onOpenAuth,
  onEnterDemo,
  onOpenApkPopup,
  isSignedIn,
}: LandingPageProps) {
  const { isDark } = useUiSettings();
  const { showToast } = useToast();
  const [downloadingApk, setDownloadingApk] = useState(false);
  const insideAndroidApp = useMemo(() => isInsideAndroidAppWrapper(), []);

  const featured = useMemo(() => {
    const approvedCourses = courses.filter((c) => c.status === 'approved');
    const realApproved = approvedCourses.filter((c) => !isEmbeddedCourseId(c.id));
    const embeddedApproved = approvedCourses.filter((c) => isEmbeddedCourseId(c.id));
    const combined = [
      ...realApproved,
      ...embeddedApproved,
      ...FEATURED_EMBEDDED_COURSES.filter((ec) => !approvedCourses.some((rc) => rc.id === ec.id)),
    ];
    return combined.slice(0, 4);
  }, [courses]);

  const spotlight = featured[0];
  const secondaryCourses = featured.slice(1, 4);

  const handleDownloadApk = async () => {
    if (onOpenApkPopup) {
      onOpenApkPopup();
      return;
    }
    setDownloadingApk(true);
    try {
      await downloadSkillSwapApk();
      showToast('Starting SkillSwap Android APK download...', 'success');
    } catch {
      showToast('Could not start APK download. Please try again.', 'error');
    } finally {
      setDownloadingApk(false);
    }
  };

  return (
    <div className="w-full pb-24 md:pb-12">
      {/* Chapter 1: Unmistakable SkillSwap Hero (Pine · Mint · Coral on Studio White) */}
      <section className="mx-auto max-w-6xl px-5 pb-14 pt-14 text-center sm:px-8 sm:pt-20 lg:pt-24">
        <div className="flex justify-center">
          <SkillSwapMark size={48} tone={isDark ? 'dark' : 'light'} />
        </div>

        <h1
          className="font-brand-display mx-auto mt-6 max-w-4xl text-balance font-extrabold leading-[1.01] tracking-[-0.045em] text-[#231B15]"
          style={{ fontSize: 'clamp(2.85rem, 6.6vw, 5.25rem)' }}
        >
          Learn directly from people who{' '}
          <span className="relative inline-block text-[var(--brand-pine)]">
            build
            <span
              aria-hidden="true"
              className="absolute -bottom-1 left-0 right-0 flex h-[6px] overflow-hidden rounded-full sm:-bottom-1.5 sm:h-[7px]"
            >
              <span className="h-full w-[62%] bg-[#00D68F]" />
              <span className="h-full w-[38%] bg-[#FF5A36]" />
            </span>
          </span>{' '}
          the craft.
        </h1>

        <p className="mx-auto mt-7 max-w-xl text-balance text-[17px] leading-relaxed text-[#5E5044]">
          Swap verified skills at zero cost, follow focused creator courses, and earn SkillCoins along the way.
        </p>

        <div className="mt-9 flex flex-wrap items-center justify-center gap-4">
          <a
            href="/courses"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('courses');
              }
            }}
            className="inline-flex min-h-[48px] items-center gap-2 whitespace-nowrap rounded-full bg-[#231B15] px-8 py-3 text-sm font-semibold text-[#FAF7F2] transition-opacity hover:opacity-90"
          >
            Browse Courses
            <ArrowRight className="h-4 w-4" />
          </a>
          <a
            href="/discover"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('discover');
              }
            }}
            className="inline-flex min-h-[48px] items-center gap-1 whitespace-nowrap rounded-full border border-[#C86D51]/45 px-6 py-3 text-sm font-semibold text-[#A1452C] transition-colors hover:bg-[#FDF3EF]"
          >
            Explore mentors
            <ArrowUpRight className="h-4 w-4" />
          </a>
        </div>

        {/* Expansive Widescreen Hero Visual with Signature Tricolor Anchor Bar */}
        <div className="mx-auto mt-14 max-w-5xl overflow-hidden rounded-[26px] border border-[#E2D8C8] bg-[#F3EDE2]">
          <img
            src={GENERATED_IMAGES.heroAtelier}
            alt="Creators and learners collaborating around a sunlit studio table on SkillSwap"
            width={1200}
            height={670}
            referrerPolicy="no-referrer"
            fetchPriority="high"
            decoding="async"
            className="aspect-[16/9] w-full object-cover"
          />
          <SkillSwapRibbon className="h-[6px]" />
        </div>

        {(!isSignedIn || !insideAndroidApp) && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs font-medium text-[#847566]">
            {!isSignedIn && (
              <button
                type="button"
                onClick={onEnterDemo}
                className="transition-colors hover:text-[#231B15]"
              >
                Preview in demo mode
              </button>
            )}
            {!insideAndroidApp && (
              <button
                type="button"
                disabled={downloadingApk}
                onClick={() => void handleDownloadApk()}
                className="transition-colors hover:text-[#231B15] disabled:opacity-60"
              >
                {downloadingApk ? 'Preparing Android APK...' : 'Download Android App'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Chapter 2: Signature Color-Coded Proof Strip */}
      <section className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid grid-cols-2 gap-y-6 border-y border-[#E2D8C8] py-9 sm:grid-cols-4 sm:gap-x-8">
          <div>
            <p className="font-mono-tabular text-3xl font-bold tracking-tight text-[var(--brand-pine)]">
              0 SC
            </p>
            <p className="mt-1 text-xs text-[#5E5044]">Direct skill swaps &amp; messages</p>
          </div>
          <div>
            <p className="font-mono-tabular text-3xl font-bold tracking-tight text-[var(--brand-mint-ink)]">
              1–50 SC
            </p>
            <p className="mt-1 text-xs text-[#5E5044]">Creator course pricing</p>
          </div>
          <div>
            <p className="font-mono-tabular text-3xl font-bold tracking-tight text-[var(--brand-coral-ink)]">
              100%
            </p>
            <p className="mt-1 text-xs text-[#5E5044]">Demo-reviewed mentors</p>
          </div>
          <div>
            <p className="font-mono-tabular text-3xl font-bold tracking-tight text-[#231B15]">
              1 / 50
            </p>
            <p className="mt-1 text-xs text-[#5E5044]">SkillCoin per 50 unique views</p>
          </div>
        </div>
      </section>

      {/* Chapter 3: Asymmetric Featured Courses Showcase */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8 sm:py-28">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-mint-ink)]">Curriculum</p>
            <h2 className="font-brand-display mt-1.5 text-3xl font-extrabold tracking-[-0.035em] text-[#231B15] sm:text-4xl">
              Featured courses.
            </h2>
          </div>
          <a
            href="/courses"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('courses');
              }
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-[var(--brand-pine)] transition-colors hover:text-[var(--brand-coral-ink)]"
          >
            View catalog
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>

        {/* Spotlight Course Row */}
        {spotlight && (
          <button
            type="button"
            onClick={() => onSelectCourse(spotlight)}
            className="group mt-10 grid w-full items-center gap-8 text-left lg:grid-cols-12 lg:gap-12"
          >
            <div className="overflow-hidden rounded-3xl bg-[#F3EDE2] lg:col-span-7">
              <img
                src={spotlight.thumbnailUrl || GENERATED_IMAGES.designCraft}
                alt={spotlight.title}
                width={960}
                height={600}
                referrerPolicy="no-referrer"
                loading="lazy"
                decoding="async"
                className="aspect-[16/10] w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.03]"
              />
            </div>

            <div className="lg:col-span-5">
              <p className="text-xs font-medium text-[#847566]">
                <span className="text-[var(--brand-coral-ink)]">{spotlight.category}</span>
                <span aria-hidden="true"> · </span>
                <span>{spotlight.level}</span>
              </p>
              <h3 className="font-brand-display mt-3 text-balance text-2xl font-bold leading-tight tracking-[-0.03em] text-[#231B15] transition-colors group-hover:text-[var(--brand-pine)] sm:text-3xl">
                {spotlight.title}
              </h3>
              <p className="mt-3 line-clamp-3 text-[15px] leading-relaxed text-[#5E5044]">
                {spotlight.description}
              </p>
              <div className="mt-6 flex items-center gap-3 text-sm">
                <MemberAvatar
                  name={spotlight.creatorName}
                  seed={spotlight.creatorId}
                  size={28}
                  interactive={false}
                />
                <span className="font-medium text-[#231B15]">{spotlight.creatorName}</span>
                <span aria-hidden="true" className="text-[#847566]">·</span>
                <span
                  className={`font-mono-tabular font-semibold ${
                    spotlight.price === 0
                      ? 'text-[var(--brand-mint-ink)]'
                      : 'text-[var(--brand-pine)]'
                  }`}
                >
                  {spotlight.price === 0 ? 'Free' : `${spotlight.price} SC`}
                </span>
              </div>
            </div>
          </button>
        )}

        {/* Secondary Borderless Media Tiles */}
        <div className="mt-14 grid grid-cols-1 gap-x-8 gap-y-12 border-t border-[#E2D8C8] pt-12 sm:grid-cols-3">
          {secondaryCourses.map((course) => (
            <button
              key={course.id}
              type="button"
              onClick={() => onSelectCourse(course)}
              className="group flex flex-col text-left"
            >
              <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[#F3EDE2]">
                <img
                  src={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                  alt={course.title}
                  width={640}
                  height={400}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
                />
              </div>
              <p className="mt-4 text-xs text-[#847566]">
                <span>{course.category}</span>
                <span aria-hidden="true"> · </span>
                <span>{course.level}</span>
              </p>
              <h3 className="font-brand-display mt-1.5 line-clamp-2 text-lg font-bold leading-snug tracking-tight text-[#231B15] transition-colors group-hover:text-[var(--brand-pine)]">
                {course.title}
              </h3>
              <div className="mt-3 flex items-center justify-between text-xs text-[#5E5044]">
                <span className="inline-flex items-center gap-2">
                  <MemberAvatar
                    name={course.creatorName}
                    seed={course.creatorId}
                    size={20}
                    interactive={false}
                  />
                  <span>{course.creatorName}</span>
                </span>
                <span
                  className={`font-mono-tabular font-semibold ${
                    course.price === 0
                      ? 'text-[var(--brand-mint-ink)]'
                      : 'text-[var(--brand-coral-ink)]'
                  }`}
                >
                  {course.price === 0 ? 'Free' : `${course.price} SC`}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Chapter 4: Full-Bleed Signature Deep Pine Brand Chapter */}
      <section className="brand-dark-chapter w-full py-24 sm:py-28">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="flex flex-col items-start justify-between gap-8 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold text-[#00D68F]">How SkillSwap works</p>
              <h2
                className="font-brand-display mt-3 text-balance font-extrabold leading-[1.05] tracking-[-0.04em] text-white"
                style={{ fontSize: 'clamp(2.15rem, 4.6vw, 3.5rem)' }}
              >
                Proof of craft before anyone teaches.
              </h2>
            </div>
            <SkillSwapMark size={64} tone="dark" className="opacity-95" />
          </div>

          <div className="brand-dark-rule mt-16 grid grid-cols-1 gap-10 border-t pt-12 md:grid-cols-3 md:gap-12">
            <div>
              <p className="font-mono-tabular text-sm font-semibold text-[#00D68F]">01</p>
              <h3 className="font-brand-display mt-4 text-xl font-bold tracking-tight text-white">
                Verify with a short demo
              </h3>
              <p className="brand-dark-muted mt-3 text-[15px] leading-relaxed">
                Every SkillSwapper uploads a private demo video reviewed by moderators before publishing skills to the directory.
              </p>
            </div>
            <div>
              <p className="font-mono-tabular text-sm font-semibold text-[#FF6F50]">02</p>
              <h3 className="font-brand-display mt-4 text-xl font-bold tracking-tight text-white">
                Swap skills at zero cost
              </h3>
              <p className="brand-dark-muted mt-3 text-[15px] leading-relaxed">
                Trade knowledge directly with peers through private threads and structured swap agreements without platform fees.
              </p>
            </div>
            <div>
              <p className="font-mono-tabular text-sm font-semibold text-[#00D68F]">03</p>
              <h3 className="font-brand-display mt-4 text-xl font-bold tracking-tight text-white">
                Publish courses and earn
              </h3>
              <p className="brand-dark-muted mt-3 text-[15px] leading-relaxed">
                Package your lessons with downloadable resources and verified certificates. Earn SkillCoins on every sale and view milestone.
              </p>
            </div>
          </div>

          {!isSignedIn && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="brand-dark-cta mt-14 inline-flex min-h-[48px] items-center gap-2 rounded-full px-8 py-3 text-sm font-semibold transition-colors"
            >
              Create free account
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      {/* Chapter 5: Open Community Mentors Directory (Dual-Tone Swap Grammar) */}
      <section className="mx-auto max-w-6xl px-5 pt-24 sm:px-8 sm:pt-28">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[var(--brand-coral-ink)]">Community</p>
            <h2 className="font-brand-display mt-1.5 text-3xl font-extrabold tracking-[-0.035em] text-[#231B15] sm:text-4xl">
              People ready to swap.
            </h2>
          </div>
          <a
            href="/discover"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
                e.preventDefault();
                onNavigate('discover');
              }
            }}
            className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-[var(--brand-pine)] transition-colors hover:text-[var(--brand-coral-ink)]"
          >
            See everyone
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>

        <div className="mt-10 divide-y divide-[#E2D8C8] border-y border-[#E2D8C8]">
          {SHOWCASE_PROFILES.map((m) => (
            <div
              key={m.uid}
              className="grid grid-cols-1 items-center gap-5 py-7 sm:grid-cols-12"
            >
              <div className="flex items-center gap-4 sm:col-span-4">
                <MemberAvatar
                  name={m.displayName}
                  seed={m.uid}
                  src={m.avatarUrl}
                  size={52}
                  className="ring-1 ring-[#E2D8C8]"
                />
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold tracking-tight text-[#231B15]">
                    {m.displayName}
                  </p>
                  <p className="truncate text-xs text-[#847566]">
                    {m.location} · {m.swapsCompleted} swaps
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-3 text-xs sm:col-span-6 sm:grid-cols-[1fr_auto_1fr] sm:gap-4">
                <div>
                  <span className="font-semibold text-[var(--brand-mint-ink)]">Teaches</span>
                  <p className="mt-0.5 text-sm font-medium text-[#231B15]">
                    {m.skillsOffered.slice(0, 2).join(', ')}
                  </p>
                </div>
                <ArrowLeftRight
                  aria-hidden="true"
                  className="hidden h-4 w-4 text-[#847566] sm:block"
                />
                <div>
                  <span className="font-semibold text-[var(--brand-coral-ink)]">Wants</span>
                  <p className="mt-0.5 text-sm font-medium text-[#5E5044]">
                    {m.skillsWanted.slice(0, 2).join(', ')}
                  </p>
                </div>
              </div>

              <div className="sm:col-span-2 sm:text-right">
                <button
                  type="button"
                  onClick={() => onNavigate('discover')}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-full border border-[#E2D8C8] px-5 py-1.5 text-xs font-semibold text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                >
                  Connect
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Chapter 6: Quiet Iconic Closing CTA */}
      {!isSignedIn && (
        <section className="mx-auto max-w-3xl px-5 pt-28 text-center sm:px-8">
          <div className="flex justify-center">
            <SkillSwapMark size={52} tone={isDark ? 'dark' : 'light'} />
          </div>
          <h2
            className="font-brand-display mt-6 text-balance font-extrabold leading-[1.06] tracking-[-0.04em] text-[#231B15]"
            style={{ fontSize: 'clamp(2.1rem, 4.2vw, 3.25rem)' }}
          >
            Start with one swap.
          </h2>
          <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#5E5044]">
            Join with a free account and claim your 10 SkillCoin welcome bonus immediately.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-8 inline-flex min-h-[48px] items-center gap-2 rounded-full bg-[#231B15] px-8 py-3 text-sm font-semibold text-[#FAF7F2] transition-opacity hover:opacity-90"
          >
            Join SkillSwap
            <ArrowRight className="h-4 w-4" />
          </button>
        </section>
      )}
    </div>
  );
}
