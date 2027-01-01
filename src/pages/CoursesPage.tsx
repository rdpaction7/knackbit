import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Check,
  ChevronDown,
  Copy,
  Paperclip,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { navigateSpaLink } from '@/src/lib/appRoutes';
import { useToast } from '@/src/components/ui/Toast';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { useBodyScrollLock } from '@/src/hooks/useBodyScrollLock';
import {
  MemberNameBadges,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { StarRatingBadge } from '@/src/components/ratings/StarRating';
import { buildRatingSummaryMap, makeRatingTargetKey } from '@/src/lib/ratingsAndQuota';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import {
  CourseClassroomModal,
  inferLessonTypeFromFilename,
} from '@/src/components/courses/CourseClassroomModal';
import { CourseFilesManager } from '@/src/components/courses/CourseFilesManager';
import { CourseOwnerCertificateModal } from '@/src/components/courses/CourseOwnerCertificateModal';
import { CreatorAnalyticsPanel } from '@/src/components/courses/CreatorAnalyticsPanel';
import { CreatorBundlesPromosPanel } from '@/src/components/courses/CreatorBundlesPromosPanel';
import { WaitlistNotifyButton } from '@/src/components/courses/WaitlistFollowBar';
import {
  enrollCourseWithPromo,
  listActiveCourseBundles,
  listMyWaitlistCourseIds,
  normalizePromoCode,
  purchaseCourseBundle,
  validatePromoCodeForCourse,
} from '@/src/services/growthService';
import {
  DEFAULT_CATEGORIES,
  GENERATED_IMAGES,
  SKILLCOIN_RULES,
} from '@/src/lib/constants';
import { EMBEDDED_COURSES, isEmbeddedCourseId } from '@/src/lib/embeddedCourses';
import { parseCourseMetaFromDescription } from '@/src/lib/courseMeta';
import {
  getStorageServerLabel,
  saveCoursePrivateFileRecord,
  uploadPrivateCourseFile,
  uploadThumbnailToSkillswpa,
} from '@/src/services/courseFilesService';
import {
  adminSetCourseStatus,
  claimCreatorViewMilestone,
  createOrUpdateCourse,
  createSafetyReport,
  deleteCourse,
  discardCourseChangeRequest,
  enrollOrPurchaseCourse,
  listApprovedCourses,
  listCategories,
  listCourseLessons,
  listCreatorCourseChangeRequests,
  listPublicRatings,
  listUserEnrollments,
  listVerifiedMemberBadges,
  makeId,
  recordUniqueCourseView,
  submitCourseChangeRequest,
  syncCourseLessons,
  type LessonDraftInput,
} from '@/src/services/firestoreService';
import type {
  Course,
  CourseBundle,
  CourseChangeRequest,
  CourseLevel,
  CoursePromoCode,
  CourseStatus,
  Enrollment,
  LessonAsset,
  LessonContentType,
  RatingSummary,
  SkillCategory,
  VerifiedMember,
} from '@/src/types';

interface CoursesPageProps {
  initialSelectedCourse?: Course | null;
  onClearInitialCourse?: () => void;
  onOpenAuth: () => void;
}

function formatCourseError(err: unknown, fallback = 'Unable to save course.'): string {
  const raw = err instanceof Error ? err.message : fallback;
  if (raw.startsWith('{') && raw.includes('"error":')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // ignore non-JSON
    }
  }
  return raw;
}

function getCourseTimeMs(course: Course): number {
  const read = (ts: unknown): number => {
    if (!ts) return 0;
    if (typeof ts === 'number') return ts;
    if (ts instanceof Date) return ts.getTime();
    if (typeof ts === 'string') {
      const parsed = Date.parse(ts);
      return Number.isNaN(parsed) ? 0 : parsed;
    }
    if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis?: unknown }).toMillis === 'function') {
      return (ts as { toMillis: () => number }).toMillis();
    }
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds?: unknown }).seconds === 'number') {
      return (ts as { seconds: number }).seconds * 1000;
    }
    return 0;
  };
  return read(course.updatedAt) || read(course.createdAt);
}

export function CoursesPage({
  initialSelectedCourse,
  onClearInitialCourse,
  onOpenAuth,
}: CoursesPageProps) {
  const { user, profile, wallet, isDemo, isAdmin, isOwner, refreshUserData } = useAuth();
  const { showToast } = useToast();

  const [courses, setCourses] = useState<Course[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [categories, setCategories] = useState<SkillCategory[]>([]);
  const [badgesMap, setBadgesMap] = useState<Map<string, VerifiedMember>>(new Map());
  const [ratingSummaries, setRatingSummaries] = useState<Map<string, RatingSummary>>(new Map());
  const [changeRequestsMap, setChangeRequestsMap] = useState<Record<string, CourseChangeRequest>>({});
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'marketplace' | 'enrolled' | 'manage'>('marketplace');
  const [manageSubTab, setManageSubTab] = useState<'courses' | 'analytics' | 'bundles'>('courses');
  const [activeBundles, setActiveBundles] = useState<CourseBundle[]>([]);
  const [waitlistCourseIds, setWaitlistCourseIds] = useState<Set<string>>(new Set());
  const [bundleConfirm, setBundleConfirm] = useState<CourseBundle | null>(null);
  const [busyBundle, setBusyBundle] = useState(false);

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ promo: CoursePromoCode; finalPrice: number } | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [search, setSearch] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') || '';
  });
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'popular' | 'price-asc' | 'price-desc'>('newest');
  const [visibleCount, setVisibleCount] = useState(24);

  const [selectedCourse, setSelectedCourse] = useState<Course | null>(initialSelectedCourse || null);
  const [previewPendingCourse, setPreviewPendingCourse] = useState<Course | null>(null);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [showCreatorModal, setShowCreatorModal] = useState(false);
  const [certificateCourse, setCertificateCourse] = useState<Course | null>(null);

  // Confirmations
  const [purchaseConfirm, setPurchaseConfirm] = useState<Course | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<Course | null>(null);
  const [busyEnroll, setBusyEnroll] = useState(false);
  const [copiedCourseId, setCopiedCourseId] = useState<string | null>(null);
  const [embeddedEnrolledIds, setEmbeddedEnrolledIds] = useState<string[]>([]);

  const embeddedStorageKey = user?.uid ? `kb_embedded_enrollments_${user.uid}` : null;

  useEffect(() => {
    if (!embeddedStorageKey) {
      setEmbeddedEnrolledIds([]);
      return;
    }
    try {
      const raw = localStorage.getItem(embeddedStorageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      setEmbeddedEnrolledIds(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
    } catch {
      setEmbeddedEnrolledIds([]);
    }
  }, [embeddedStorageKey]);

  const handleCopyCourseId = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedCourseId(id);
      showToast(`Copied Course ID: ${id}`, 'info');
      setTimeout(() => setCopiedCourseId(null), 2000);
    } catch {
      showToast(`Course ID: ${id}`, 'info');
    }
  };

  const loadAll = async (forceRefresh = false) => {
    setLoading(true);
    try {
      const [cList, catList, eList, crList, badges, ratings, bundleList, waitSet] =
        await Promise.all([
          listApprovedCourses(user?.uid, forceRefresh),
          listCategories(),
          user ? listUserEnrollments(user.uid) : Promise.resolve([]),
          user ? listCreatorCourseChangeRequests(user.uid) : Promise.resolve([]),
          listVerifiedMemberBadges(),
          listPublicRatings(),
          listActiveCourseBundles(),
          user ? listMyWaitlistCourseIds(user.uid) : Promise.resolve(new Set<string>()),
        ]);
      setCourses(cList);
      setCategories(catList);
      setEnrollments(eList);
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
      setActiveBundles(bundleList);
      setWaitlistCourseIds(waitSet);
      const map: Record<string, CourseChangeRequest> = {};
      crList.forEach((cr) => {
        map[cr.courseId] = cr;
      });
      setChangeRequestsMap(map);
    } catch {
      setCourses([]);
      setCategories(DEFAULT_CATEGORIES.map((c) => ({ ...c, createdAt: null, updatedAt: null })));
      setChangeRequestsMap({});
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll(true);
  }, [user?.uid]);

  useEffect(() => {
    if (initialSelectedCourse) {
      setSelectedCourse(initialSelectedCourse);
    }
  }, [initialSelectedCourse]);

  useEffect(() => {
    setVisibleCount(24);
  }, [search, categoryFilter, priceFilter, sortBy]);

  const enrolledCourseIds = new Set([...enrollments.map((e) => e.courseId), ...embeddedEnrolledIds]);
  const combinedCourses = [
    ...courses,
    ...EMBEDDED_COURSES.filter((ec) => !courses.some((rc) => rc.id === ec.id)),
  ];

  const sortCourseList = (a: Course, b: Course): number => {
    if (sortBy === 'price-asc') {
      const diff = a.price - b.price;
      if (diff !== 0) return diff;
      return getCourseTimeMs(b) - getCourseTimeMs(a);
    }
    if (sortBy === 'price-desc') {
      const diff = b.price - a.price;
      if (diff !== 0) return diff;
      return getCourseTimeMs(b) - getCourseTimeMs(a);
    }
    if (sortBy === 'popular') {
      const diff = (b.enrollmentsCount || 0) - (a.enrollmentsCount || 0);
      if (diff !== 0) return diff;
      return getCourseTimeMs(b) - getCourseTimeMs(a);
    }
    // 'newest'
    const timeDiff = getCourseTimeMs(b) - getCourseTimeMs(a);
    if (timeDiff !== 0) return timeDiff;
    return (b.enrollmentsCount || 0) - (a.enrollmentsCount || 0);
  };

  const filteredApprovedCourses = combinedCourses
    .filter((c) => c.status === 'approved')
    .filter((c) => {
      if (categoryFilter !== 'All' && c.category !== categoryFilter) return false;
      if (priceFilter === 'free' && c.price !== 0) return false;
      if (priceFilter === 'paid' && c.price === 0) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      const { cleanDescription } = parseCourseMetaFromDescription(c.description);
      return (
        c.title.toLowerCase().includes(q) ||
        cleanDescription.toLowerCase().includes(q) ||
        c.creatorName.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        ((isAdmin || isOwner) && c.id.toLowerCase().includes(q))
      );
    });

  // Always keep real community-uploaded approved courses strictly above embedded open courses
  const realMarketplaceCourses = filteredApprovedCourses
    .filter((c) => !isEmbeddedCourseId(c.id))
    .sort(sortCourseList);
  const openMarketplaceCourses = filteredApprovedCourses
    .filter((c) => isEmbeddedCourseId(c.id))
    .sort(sortCourseList);
  const marketplaceCourses = [...realMarketplaceCourses, ...openMarketplaceCourses];

  const enrolledCoursesList = combinedCourses.filter((c) => enrolledCourseIds.has(c.id));
  const myCreatedCourses = courses.filter((c) => user && c.creatorId === user.uid);

  const handleOpenCourse = async (course: Course) => {
    setSelectedCourse(course);
    if (user && !isEmbeddedCourseId(course.id) && course.status === 'approved') {
      const recorded = await recordUniqueCourseView(course.id, user.uid);
      if (recorded) {
        setCourses((prev) =>
          prev.map((c) =>
            c.id === course.id ? { ...c, uniqueViewsCount: (c.uniqueViewsCount || 0) + 1 } : c
          )
        );
        setSelectedCourse((prev) =>
          prev && prev.id === course.id
            ? { ...prev, uniqueViewsCount: (prev.uniqueViewsCount || 0) + 1 }
            : prev
        );
      }
    }
  };

  const handleEnrollOrPurchase = async (course: Course) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    if (isDemo) {
      showToast(
        isEmbeddedCourseId(course.id)
          ? 'All lessons are open to stream now. Sign in to save this course to your Library.'
          : 'Demo Explorer cannot purchase or enroll in live courses. Sign in to continue.',
        isEmbeddedCourseId(course.id) ? 'info' : 'error'
      );
      return;
    }
    if (isEmbeddedCourseId(course.id)) {
      const next = embeddedEnrolledIds.includes(course.id)
        ? embeddedEnrolledIds
        : [...embeddedEnrolledIds, course.id];
      setEmbeddedEnrolledIds(next);
      if (embeddedStorageKey) {
        try {
          localStorage.setItem(embeddedStorageKey, JSON.stringify(next));
        } catch {
          // ignore storage limits
        }
      }
      showToast(`Added "${course.title}" to your Library.`, 'success');
      return;
    }
    if (course.status !== 'approved') {
      showToast(
        course.status === 'pending'
          ? 'This course is awaiting admin approval and cannot be purchased or enrolled in yet.'
          : 'This course is not approved for enrollment.',
        'error'
      );
      return;
    }
    if (course.price > 0) {
      setPurchaseConfirm(course);
      return;
    }
    await executeEnrollment(course);
  };

  const executeEnrollment = async (course: Course) => {
    if (!user || busyEnroll) return;
    setBusyEnroll(true);
    try {
      if (appliedPromo && course.price > 0) {
        const res = await enrollCourseWithPromo(course.id, user.uid, appliedPromo.promo.code);
        showToast(
          `Unlocked "${course.title}" with ${appliedPromo.promo.code} for ${res.pricePaid} SC!`,
          'success'
        );
      } else {
        await enrollOrPurchaseCourse(course.id, user.uid);
        showToast(
          course.price === 0
            ? `Enrolled in "${course.title}" for free.`
            : `Purchased "${course.title}" for ${course.price} SkillCoins.`,
          'success'
        );
      }
      setPurchaseConfirm(null);
      setPromoInput('');
      setAppliedPromo(null);
      setPromoError(null);
      await loadAll();
      await refreshUserData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Enrollment failed.', 'error');
    } finally {
      setBusyEnroll(false);
    }
  };

  const handleApplyPromo = async () => {
    if (!purchaseConfirm || checkingPromo) return;
    setCheckingPromo(true);
    setPromoError(null);
    try {
      const res = await validatePromoCodeForCourse(purchaseConfirm, promoInput);
      setAppliedPromo(res);
      showToast(`Code ${res.promo.code} applied (-${res.promo.discountPercent}%).`, 'success');
    } catch (err) {
      setAppliedPromo(null);
      setPromoError(err instanceof Error ? err.message : 'Invalid promo code.');
    } finally {
      setCheckingPromo(false);
    }
  };

  const handlePurchaseBundle = async () => {
    if (!user || !bundleConfirm || busyBundle) return;
    setBusyBundle(true);
    try {
      const res = await purchaseCourseBundle(bundleConfirm.id, user.uid);
      showToast(
        `Unlocked ${res.unlockedCount} course(s) from "${bundleConfirm.title}" for ${res.bundlePrice} SC!`,
        'success'
      );
      setBundleConfirm(null);
      await loadAll();
      await refreshUserData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Bundle purchase failed.', 'error');
    } finally {
      setBusyBundle(false);
    }
  };

  const handleClaimCreatorReward = async (course: Course) => {
    if (!user) return;
    try {
      const res = await claimCreatorViewMilestone(course.id, user.uid);
      showToast(`Claimed +1 SkillCoin for reaching ${res.milestone * 50} unique views!`, 'success');
      await loadAll();
      await refreshUserData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot claim milestone yet.', 'error');
    }
  };

  const handleDeleteCourse = async () => {
    if (!deleteConfirm) return;
    try {
      await deleteCourse(deleteConfirm.id);
      showToast('Course removed.', 'success');
      setDeleteConfirm(null);
      setSelectedCourse(null);
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete course.', 'error');
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 px-5 py-12 pb-28 sm:px-8 sm:py-16">
      {/* Editorial Masthead */}
      <header className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-medium text-[var(--brand-mint-ink)]">Curriculum</p>
          <h1
            className="mt-2 font-semibold leading-[1.06] tracking-[-0.035em] text-[var(--text-espresso)]"
            style={{ fontSize: 'clamp(2.2rem, 4.5vw, 3.25rem)' }}
          >
            Courses.
          </h1>
          <p className="mt-2 max-w-lg text-[15px] text-[var(--text-umber)]">
            Open lessons and creator-published classes (1–50 SC) — or{' '}
            <a
              href="/discover"
              onClick={(e) => navigateSpaLink(e, '/discover')}
              className="font-medium text-[var(--brand-pine)] underline-offset-4 hover:underline"
            >
              swap skills directly
            </a>
            .
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!user) {
              onOpenAuth();
              return;
            }
            if (isDemo) {
              showToast('Demo Explorer cannot publish or upload courses.', 'error');
              return;
            }
            setEditingCourse(null);
            setShowCreatorModal(true);
          }}
          className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] sm:w-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Publish course
        </button>
      </header>

      {/* Clean Underline Tab Navigation */}
      <div className="mt-10 flex flex-col gap-4 border-b border-[var(--lg-border)] pb-4 lg:flex-row lg:items-center lg:justify-between lg:pb-0">
        <div className="flex items-center gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('marketplace')}
            className={`relative shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition-colors ${
              tab === 'marketplace'
                ? 'text-[var(--text-espresso)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
            }`}
          >
            Browse All
            {tab === 'marketplace' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('enrolled')}
            className={`relative shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition-colors ${
              tab === 'enrolled'
                ? 'text-[var(--text-espresso)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
            }`}
          >
            Library ({enrolledCoursesList.length})
            {tab === 'enrolled' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`relative shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition-colors ${
              tab === 'manage'
                ? 'text-[var(--text-espresso)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
            }`}
          >
            Manage ({myCreatedCourses.length})
            {tab === 'manage' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
        </div>

        {tab === 'marketplace' && (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center lg:pb-2.5">
            <div className="relative col-span-2 w-full sm:w-52">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search courses"
                aria-label="Search courses"
                className="min-h-[40px] w-full rounded-full border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] py-1.5 pl-9 pr-3.5 text-xs text-[var(--text-espresso)] focus:outline-none"
              />
            </div>

            <div className="relative col-span-2 min-w-0 w-full sm:w-auto">
              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="min-h-[40px] w-full max-w-full appearance-none rounded-full border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] py-1.5 pl-3.5 pr-9 text-xs font-medium text-[var(--text-espresso)] focus:outline-none sm:w-auto"
              >
                <option value="All">All categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            </div>

            <div className="relative min-w-0 w-full sm:w-auto">
              <select
                aria-label="Filter by price"
                value={priceFilter}
                onChange={(e) => setPriceFilter(e.target.value as 'all' | 'free' | 'paid')}
                className="min-h-[40px] w-full max-w-full appearance-none rounded-full border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] py-1.5 pl-3.5 pr-9 text-xs font-medium text-[var(--text-espresso)] focus:outline-none sm:w-auto"
              >
                <option value="all">All prices</option>
                <option value="free">Free</option>
                <option value="paid">Paid</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            </div>

            <div className="relative min-w-0 w-full sm:w-auto">
              <select
                aria-label="Sort courses"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'newest' | 'popular' | 'price-asc' | 'price-desc')}
                className="min-h-[40px] w-full max-w-full appearance-none rounded-full border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] py-1.5 pl-3.5 pr-9 text-xs font-medium text-[var(--text-espresso)] focus:outline-none sm:w-auto"
              >
                <option value="newest">Newest</option>
                <option value="popular">Popular</option>
                <option value="price-asc">Price: Low</option>
                <option value="price-desc">Price: High</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            </div>
          </div>
        )}
      </div>



      {/* Course Lists */}
      {loading ? (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 animate-pulse rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)]" />
          ))}
        </div>
      ) : tab === 'marketplace' ? (
        marketplaceCourses.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-dashed border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-10 text-center">
            <p className="font-serif-display text-xl text-[var(--text-espresso)]">No courses match these filters</p>
            <p className="mt-1 text-sm text-[var(--text-umber)]">Try broadening your search or category filter.</p>
          </div>
        ) : (
          <div className="mt-6 space-y-10">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-umber)]">
              <span className="font-mono-tabular">
                {realMarketplaceCourses.length > 0
                  ? `${realMarketplaceCourses.length} community · ${Math.min(visibleCount, openMarketplaceCourses.length)} of ${openMarketplaceCourses.length} open courses`
                  : `Showing ${Math.min(visibleCount, openMarketplaceCourses.length)} of ${openMarketplaceCourses.length} courses`}
              </span>
              {openMarketplaceCourses.length > visibleCount && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(openMarketplaceCourses.length)}
                  className="font-medium text-[var(--brand-pine)] underline decoration-[var(--brand-pine)]/40 underline-offset-4 hover:opacity-80"
                >
                  Show all {marketplaceCourses.length}
                </button>
              )}
            </div>

            {(() => {
              const renderCourseCard = (course: Course) => {
                const enrolled = enrolledCourseIds.has(course.id);
                const isOwnerUser = user?.uid === course.creatorId;
                const { cleanDescription, approvedByFromDesc } = parseCourseMetaFromDescription(course.description);
                return (
                  <article
                    key={course.id}
                    className="group flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => void handleOpenCourse(course)}
                      className="aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[var(--lg-surface-subtle)] text-left"
                    >
                      <img
                        src={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                        alt={`${course.title} — ${course.category} course cover`}
                        width={960}
                        height={600}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
                      />
                    </button>
                    <div className="flex flex-1 flex-col justify-between pt-4">
                      <div>
                        <p className="text-xs text-[var(--text-muted)]">
                          <span>{course.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{course.level}</span>
                          {enrolled && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span className="font-medium text-[var(--brand-mint-ink)]">Enrolled</span>
                            </>
                          )}
                        </p>
                        <h2 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-[var(--text-espresso)]">
                          <button
                            type="button"
                            onClick={() => void handleOpenCourse(course)}
                            className="text-left transition-colors hover:text-[var(--brand-pine)]"
                          >
                            {course.title}
                          </button>
                        </h2>

                        {((isAdmin || isOwner) || approvedByFromDesc) && (
                          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-muted)]">
                            {(isAdmin || isOwner) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleCopyCourseId(course.id);
                                }}
                                title="Copy Course ID"
                                className="font-mono-tabular inline-flex items-center gap-1 text-[var(--brand-pine)] hover:text-[var(--text-espresso)]"
                              >
                                {copiedCourseId === course.id ? (
                                  <Check className="h-3 w-3 text-[var(--brand-mint-ink)]" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                <span>{course.id}</span>
                              </button>
                            )}
                            {approvedByFromDesc && (
                              <span className="text-[var(--brand-mint-ink)]">
                                Verified by {approvedByFromDesc}
                              </span>
                            )}
                          </div>
                        )}

                        <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[var(--text-umber)]">{cleanDescription}</p>
                      </div>

                      <div>
                        {(isAdmin || isOwner) && !isEmbeddedCourseId(course.id) && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[var(--lg-border)] pt-2.5 text-[10px]">
                            <span className="font-semibold text-[var(--text-muted)]">Admin:</span>
                            {course.status !== 'approved' && (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const approver = isOwner ? 'Owner' : (profile?.displayName || user?.email || 'Admin');
                                    await adminSetCourseStatus(course.id, 'approved', approver);
                                    showToast(`Approved "${course.title}".`, 'success');
                                    await loadAll(true);
                                  }}
                                  className="rounded-full bg-[var(--lg-success-bg)] px-2.5 py-0.5 font-medium text-[var(--lg-success-text)] transition-opacity hover:opacity-85"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await adminSetCourseStatus(course.id, 'rejected');
                                    showToast(`Denied "${course.title}".`, 'info');
                                    await loadAll(true);
                                  }}
                                  className="rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] px-2.5 py-0.5 font-medium text-[var(--lg-danger-text)] transition-opacity hover:opacity-85"
                                >
                                  Deny
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await adminSetCourseStatus(course.id, 'suspended');
                                showToast(`Suspended "${course.title}".`, 'info');
                                await loadAll(true);
                              }}
                              className="rounded-full border border-[var(--lg-border)] px-2.5 py-0.5 text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                            >
                              Suspend
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirm(course)}
                              className="rounded-full border border-[var(--lg-danger-border)] px-2.5 py-0.5 text-[var(--lg-danger-text)] transition-colors hover:bg-[var(--lg-danger-bg)]"
                            >
                              Delete
                            </button>
                          </div>
                        )}

                        <div className="mt-4 flex items-center justify-between gap-3 border-t border-[var(--lg-border)] pt-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <MemberAvatar
                              name={course.creatorName}
                              seed={course.creatorId}
                              size={24}
                              interactive={false}
                            />
                            <div className="min-w-0">
                              <p className="flex items-center gap-1 text-xs font-medium text-[var(--text-espresso)]">
                                <span className="truncate">{course.creatorName}</span>
                                {(() => {
                                  const badge = resolveMemberBadgeState(badgesMap.get(course.creatorId));
                                  return (
                                    <MemberNameBadges
                                      roleBadge={badge.roleBadge}
                                      isVerified={badge.isVerified}
                                    />
                                  );
                                })()}
                              </p>
                              <p className="font-mono-tabular flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                                <span>{course.enrollmentsCount} enrolled</span>
                                <StarRatingBadge
                                  summary={ratingSummaries.get(makeRatingTargetKey('course', course.id)) || null}
                                />
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleOpenCourse(course)}
                            className="inline-flex min-h-[36px] shrink-0 items-center justify-center rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
                          >
                            {isOwnerUser ? 'Manage' : enrolled ? 'Open' : course.price === 0 ? 'Free' : `${course.price} SC`}
                          </button>
                        </div>
                        {!isOwnerUser && !isEmbeddedCourseId(course.id) && course.status !== 'approved' && (
                          <div className="mt-3 flex justify-end">
                            <WaitlistNotifyButton
                              courseId={course.id}
                              courseTitle={course.title}
                              creatorId={course.creatorId}
                              userId={user?.uid}
                              userName={profile?.displayName || user?.displayName || 'Learner'}
                              isDemo={isDemo}
                              isWaitlisted={waitlistCourseIds.has(course.id)}
                              onToggle={(next) =>
                                setWaitlistCourseIds((prev) => {
                                  const copy = new Set(prev);
                                  if (next) copy.add(course.id);
                                  else copy.delete(course.id);
                                  return copy;
                                })
                              }
                              onOpenAuth={onOpenAuth}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              };

              return (
                <>
                  {activeBundles.length > 0 && categoryFilter === 'All' && !search.trim() && (
                    <section className="space-y-4">
                      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--lg-border)] pb-2.5">
                        <h3 className="font-serif-display text-2xl font-medium tracking-tight text-[var(--text-espresso)]">
                          Course Bundles
                        </h3>
                        <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                          Up to {Math.max(...activeBundles.map((b) => b.discountPercent))}% off
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--lg-border)] border-b border-[var(--lg-border)]">
                        {activeBundles.map((bundle) => {
                          const isOwnBundle = user?.uid === bundle.creatorId;
                          const allOwned = bundle.courseIds.every((id) => enrolledCourseIds.has(id));
                          return (
                            <div
                              key={bundle.id}
                              className="flex flex-col justify-between gap-5 py-6 md:flex-row md:items-center"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="text-xs text-[var(--text-muted)]">
                                  <span className="font-medium text-[var(--brand-mint-ink)]">
                                    Save {bundle.discountPercent}%
                                  </span>
                                  <span aria-hidden="true"> · </span>
                                  <span className="font-mono-tabular">{bundle.courseIds.length} courses</span>
                                  <span aria-hidden="true"> · </span>
                                  <span>{bundle.creatorName}</span>
                                </p>
                                <h4 className="mt-1 font-serif-display text-xl font-semibold tracking-tight text-[var(--text-espresso)]">
                                  {bundle.title}
                                </h4>
                                <p className="mt-1 max-w-2xl truncate text-sm text-[var(--text-umber)]">
                                  {bundle.courseTitles.join(' · ')}
                                </p>
                              </div>

                              <div className="flex shrink-0 items-center gap-5">
                                <div className="font-mono-tabular text-right">
                                  <p className="text-xs text-[var(--text-muted)] line-through">
                                    {bundle.originalPrice} SC
                                  </p>
                                  <p className="text-xl font-semibold text-[var(--text-espresso)]">
                                    {bundle.bundlePrice} SC
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={allOwned || isOwnBundle}
                                  onClick={() => {
                                    if (!user) {
                                      onOpenAuth();
                                      return;
                                    }
                                    if (isDemo) {
                                      showToast('Sign in to purchase course bundles.', 'info');
                                      return;
                                    }
                                    setBundleConfirm(bundle);
                                  }}
                                  className="min-h-[40px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45"
                                >
                                  {allOwned ? 'Owned' : isOwnBundle ? 'Your bundle' : 'Get bundle'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {realMarketplaceCourses.length > 0 && (
                    <section className="space-y-5">
                      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--lg-border)] pb-2.5">
                        <h3 className="font-serif-display text-2xl font-medium tracking-tight text-[var(--text-espresso)]">
                          Community Courses
                        </h3>
                        <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                          {realMarketplaceCourses.length} published
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
                        {realMarketplaceCourses.map(renderCourseCard)}
                      </div>
                    </section>
                  )}

                  {openMarketplaceCourses.length > 0 && (
                    <section className="space-y-5">
                      {realMarketplaceCourses.length > 0 && (
                        <div className="flex items-baseline justify-between gap-3 border-b border-[var(--lg-border)] pb-2.5">
                          <h3 className="font-serif-display text-2xl font-medium tracking-tight text-[var(--text-espresso)]">
                            Open Courses
                          </h3>
                          <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                            {openMarketplaceCourses.length} free
                          </span>
                        </div>
                      )}
                      <div className="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
                        {openMarketplaceCourses.slice(0, visibleCount).map(renderCourseCard)}
                      </div>
                    </section>
                  )}
                </>
              );
            })()}

            {openMarketplaceCourses.length > visibleCount && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  className="min-h-[42px] rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                >
                  Load {Math.min(24, openMarketplaceCourses.length - visibleCount)} more
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(openMarketplaceCourses.length)}
                  className="min-h-[42px] rounded-full bg-[var(--lg-cta-bg)] px-5 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
                >
                  Show all ({marketplaceCourses.length})
                </button>
              </div>
            )}
          </div>
        )
      ) : tab === 'enrolled' ? (
        !user ? (
          <div className="mt-10 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-10 text-center">
            <p className="font-serif-display text-xl text-[var(--text-espresso)]">Sign in to view your library</p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="mt-4 min-h-[42px] rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-sm font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
            >
              Sign in
            </button>
          </div>
        ) : enrolledCoursesList.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-10 text-center">
            <p className="font-serif-display text-xl text-[var(--text-espresso)]">Your library is empty</p>
            <p className="mt-1.5 text-sm text-[var(--text-umber)]">Enroll in any free or SkillCoin course to access its lessons.</p>
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {enrolledCoursesList.map((course) => (
              <article key={course.id} className="group flex flex-col">
                <button
                  type="button"
                  onClick={() => void handleOpenCourse(course)}
                  className="aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[var(--lg-surface-subtle)] text-left"
                >
                  <img
                    src={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                    alt={`${course.title} cover`}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
                  />
                </button>
                <div className="flex flex-1 flex-col justify-between pt-4">
                  <div>
                    <p className="text-xs text-[var(--text-muted)]">
                      <span className="font-medium text-[var(--brand-mint-ink)]">Enrolled</span>
                      <span aria-hidden="true"> · </span>
                      <span>{course.category}</span>
                    </p>
                    <h2 className="mt-1 text-lg font-semibold leading-snug tracking-tight text-[var(--text-espresso)]">
                      <button
                        type="button"
                        onClick={() => void handleOpenCourse(course)}
                        className="text-left transition-colors hover:text-[var(--brand-pine)]"
                      >
                        {course.title}
                      </button>
                    </h2>
                    <p className="mt-1 text-xs text-[var(--text-umber)]">By {course.creatorName}</p>
                  </div>
                  <div className="mt-4 border-t border-[var(--lg-border)] pt-3">
                    <button
                      type="button"
                      onClick={() => void handleOpenCourse(course)}
                      className="inline-flex min-h-[38px] items-center justify-center rounded-full bg-[var(--lg-cta-bg)] px-5 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
                    >
                      Open classroom
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : (
        /* Manage Courses Tab (Course Owners) */
        !user || isDemo ? (
          <div className="mt-10 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-10 text-center">
            <p className="font-serif-display text-xl text-[var(--text-espresso)]">Creator Studio requires a signed-in account</p>
            <p className="mt-1.5 text-sm text-[var(--text-umber)]">Demo Explorer cannot publish or manage courses.</p>
          </div>
        ) : (
          <div className="mt-6">
            <div className="flex items-center gap-6 overflow-x-auto border-b border-[var(--lg-border)]">
              {(
                [
                  { id: 'courses', label: `Courses (${myCreatedCourses.length})` },
                  { id: 'analytics', label: 'Analytics' },
                  { id: 'bundles', label: 'Bundles & Promos' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setManageSubTab(item.id)}
                  className={`relative shrink-0 whitespace-nowrap pb-3 text-sm font-medium transition-colors ${
                    manageSubTab === item.id
                      ? 'text-[var(--text-espresso)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-espresso)]'
                  }`}
                >
                  {item.label}
                  {manageSubTab === item.id && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#00D68F]" />
                  )}
                </button>
              ))}
            </div>

            {manageSubTab === 'analytics' ? (
              <CreatorAnalyticsPanel creatorId={user.uid} creatorCourses={myCreatedCourses} />
            ) : manageSubTab === 'bundles' ? (
              <CreatorBundlesPromosPanel
                creatorId={user.uid}
                creatorName={profile?.displayName || user.displayName || 'Creator'}
                creatorCourses={myCreatedCourses}
              />
            ) : myCreatedCourses.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-10 text-center">
                <p className="font-serif-display text-xl text-[var(--text-espresso)]">No published courses yet</p>
                <p className="mt-1.5 text-sm text-[var(--text-umber)]">Publish a course and earn 1 SkillCoin for every 50 unique views.</p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCourse(null);
                    setShowCreatorModal(true);
                  }}
                  className="mt-5 min-h-[42px] rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-sm font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                >
                  Create your first course
                </button>
              </div>
            ) : (
              <div className="mt-4 divide-y divide-[var(--lg-border)]">
                {myCreatedCourses.map((course) => {
              const nextMilestone = (course.rewardedMilestones || 0) + 1;
              const requiredViews = nextMilestone * SKILLCOIN_RULES.CREATOR_VIEWS_PER_COIN;
              const eligible = (course.uniqueViewsCount || 0) >= requiredViews;
              const changeReq = changeRequestsMap[course.id];
              const hasPendingEdit = course.status === 'approved' && changeReq?.status === 'pending';
              const hasDeclinedEdit = course.status === 'approved' && changeReq?.status === 'rejected';
              return (
                <div
                  key={course.id}
                  className="flex flex-col justify-between gap-4 py-6 lg:flex-row lg:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-4">
                    <button
                      type="button"
                      onClick={() => void handleOpenCourse(course)}
                      className="hidden aspect-[16/10] w-28 shrink-0 overflow-hidden rounded-xl bg-[var(--lg-surface-subtle)] sm:block"
                    >
                      <img
                        src={course.thumbnailUrl || GENERATED_IMAGES.designCraft}
                        alt={course.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[var(--text-muted)]">
                        <span className="font-semibold capitalize text-[var(--brand-pine)]">
                          {course.status === 'pending'
                            ? 'Pending approval'
                            : course.status === 'draft'
                            ? 'Draft'
                            : course.status}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">
                          {course.price === 0 ? 'Free' : `${course.price} SC`}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono-tabular">
                          {course.uniqueViewsCount} views ({course.rewardedMilestones} SC claimed)
                        </span>
                      </p>
                      <h2 className="mt-1 truncate font-serif-display text-xl font-semibold text-[var(--text-espresso)]">
                        {course.title}
                      </h2>
                      {(isAdmin || isOwner) && (
                        <button
                          type="button"
                          onClick={() => void handleCopyCourseId(course.id)}
                          title="Copy Course ID"
                          className="font-mono-tabular mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-espresso)]"
                        >
                          {copiedCourseId === course.id ? (
                            <Check className="h-3 w-3 text-[var(--brand-mint-ink)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{course.id}</span>
                        </button>
                      )}
                      {hasPendingEdit && (
                        <p className="mt-1.5 text-xs font-medium text-[var(--brand-pine)]">
                          Edit request pending review — learners see the current live version until approved.
                        </p>
                      )}
                      {hasDeclinedEdit && (
                        <p className="mt-1.5 text-xs text-[var(--lg-danger-text)]">
                          Last edit declined{changeReq.reviewNote ? ` (${changeReq.reviewNote})` : ''}. The previous version remains live.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                    <button
                      type="button"
                      disabled={!eligible}
                      onClick={() => void handleClaimCreatorReward(course)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-success-border)] bg-[var(--lg-success-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--lg-success-text)] disabled:opacity-45"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{eligible ? 'Claim +1 SC' : `${course.uniqueViewsCount}/${requiredViews} views`}</span>
                    </button>
                    {hasPendingEdit && changeReq && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPreviewPendingCourse({
                              ...course,
                              title: changeReq.title,
                              description: changeReq.description,
                              category: changeReq.category,
                              level: changeReq.level,
                              price: changeReq.price,
                              thumbnailUrl: changeReq.thumbnailUrl,
                              previewVideoUrl: changeReq.previewVideoUrl,
                              assetUrl: changeReq.assetUrl,
                              assetFilename: changeReq.assetFilename,
                              syllabusSummary: changeReq.syllabusSummary,
                            })
                          }
                          className="min-h-[38px] whitespace-nowrap rounded-full border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--brand-pine)] hover:opacity-90"
                        >
                          Preview edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await discardCourseChangeRequest(course.id);
                            showToast('Discarded pending edit request. Live course stays unchanged.', 'info');
                            await loadAll();
                          }}
                          className="min-h-[38px] whitespace-nowrap rounded-full border border-[var(--lg-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-umber)] hover:text-[var(--text-espresso)]"
                        >
                          Discard
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setCertificateCourse(course)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]"
                    >
                      <Award className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                      <span>Certificates</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCourse(course);
                        setShowCreatorModal(true);
                      }}
                      className="min-h-[38px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                    >
                      {hasPendingEdit ? 'Edit request' : 'Manage'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(course)}
                      aria-label={`Delete ${course.title}`}
                      className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] text-[var(--lg-danger-text)] hover:opacity-90"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
              </div>
            )}
          </div>
        )
      )}

      {/* Course Classroom Modal (In-Website Lesson 1..N Viewer) */}
      {selectedCourse && (
        <CourseClassroomModal
          course={selectedCourse}
          isEnrolled={enrolledCourseIds.has(selectedCourse.id)}
          isOwner={Boolean(user?.uid && selectedCourse.creatorId && user.uid === selectedCourse.creatorId)}
          isAdmin={isAdmin}
          isPlatformOwner={isOwner}
          isDemo={isDemo}
          userId={user?.uid || null}
          studentName={profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'SkillSwap Learner'}
          viewerLabel={profile?.username || profile?.displayName || user?.email?.split('@')[0] || 'member'}
          walletBalance={wallet?.balance ?? 0}
          onClose={() => {
            setSelectedCourse(null);
            onClearInitialCourse?.();
          }}
          onEnroll={() => void handleEnrollOrPurchase(selectedCourse)}
          onOpenAuth={onOpenAuth}
          onManage={() => {
            setEditingCourse(selectedCourse);
            setSelectedCourse(null);
            setShowCreatorModal(true);
          }}
          onReport={async (reason, details) => {
            if (!user || isDemo) {
              showToast('Sign in with a real account to submit a report.', 'error');
              return;
            }
            try {
              await createSafetyReport({
                reporterId: user.uid,
                targetType: 'course',
                targetId: selectedCourse.id,
                reason,
                details,
              });
              showToast('Report submitted for moderator review.', 'success');
            } catch (err) {
              showToast(err instanceof Error ? err.message : 'Unable to submit report.', 'error');
            }
          }}
        />
      )}

      {/* Creator Preview of Pending Change Request */}
      {previewPendingCourse && (
        <CourseClassroomModal
          course={previewPendingCourse}
          isEnrolled={true}
          isOwner={true}
          isAdmin={isAdmin}
          isPlatformOwner={isOwner}
          isDemo={false}
          viewerLabel={profile?.username || profile?.displayName || user?.email?.split('@')[0] || 'creator'}
          walletBalance={wallet?.balance ?? 0}
          lessonsSource="courseChangeRequests"
          previewBanner="You are previewing your pending edit request. Learners still see the unchanged live version until the Owner or an Admin approves these changes."
          onClose={() => setPreviewPendingCourse(null)}
          onEnroll={() => {}}
          onManage={() => {
            const live = courses.find((c) => c.id === previewPendingCourse.id) || previewPendingCourse;
            setPreviewPendingCourse(null);
            setEditingCourse(live);
            setShowCreatorModal(true);
          }}
          onReport={async () => {}}
        />
      )}

      {/* Course Creator / Editor Modal */}
      {showCreatorModal && user && (
        <CourseCreatorModal
          initial={editingCourse}
          pendingChangeReq={editingCourse ? changeRequestsMap[editingCourse.id] || null : null}
          creatorId={user.uid}
          creatorName={profile?.displayName || user.displayName || 'Creator'}
          isAdmin={isAdmin}
          isOwner={isOwner}
          categories={categories}
          onClose={() => {
            setShowCreatorModal(false);
            setEditingCourse(null);
          }}
          onSaved={async () => {
            setShowCreatorModal(false);
            setEditingCourse(null);
            await loadAll();
          }}
        />
      )}

      {/* Course Owner Certificate Editor Modal (Course Name, Category, ID Only) */}
      {certificateCourse && user && (
        <CourseOwnerCertificateModal
          course={certificateCourse}
          creatorUid={user.uid}
          categories={categories}
          onClose={() => setCertificateCourse(null)}
        />
      )}

      <ConfirmDialog
        open={Boolean(purchaseConfirm)}
        title="Confirm Course Purchase"
        description={
          purchaseConfirm
            ? `Spend ${appliedPromo ? appliedPromo.finalPrice : purchaseConfirm.price} SkillCoins to unlock "${purchaseConfirm.title}"? Your current balance is ${wallet?.balance ?? 0} SC.`
            : ''
        }
        confirmLabel={`Pay ${appliedPromo ? appliedPromo.finalPrice : (purchaseConfirm?.price ?? 0)} SkillCoins`}
        busy={busyEnroll}
        onConfirm={() => purchaseConfirm && void executeEnrollment(purchaseConfirm)}
        onCancel={() => {
          setPurchaseConfirm(null);
          setPromoInput('');
          setAppliedPromo(null);
          setPromoError(null);
        }}
      >
        <div className="space-y-2 border-t border-[var(--lg-border)] pt-4">
          <label className="block text-xs font-medium text-[var(--text-umber)]">
            Promo code (optional)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={promoInput}
              onChange={(e) => {
                setPromoInput(normalizePromoCode(e.target.value));
                setPromoError(null);
                if (appliedPromo) setAppliedPromo(null);
              }}
              placeholder="ENTERCODE"
              className="font-mono-tabular min-h-[40px] flex-1 rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm uppercase text-[var(--text-espresso)] focus:outline-none"
            />
            <button
              type="button"
              disabled={checkingPromo || promoInput.length < 3}
              onClick={() => void handleApplyPromo()}
              className="min-h-[40px] whitespace-nowrap rounded-full border border-[var(--lg-border)] px-4 py-2 text-xs font-semibold text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] disabled:opacity-45"
            >
              {checkingPromo ? 'Checking...' : 'Apply'}
            </button>
          </div>
          {appliedPromo && (
            <p className="text-xs font-medium text-[var(--brand-mint-ink)]">
              Saved {Math.max(0, (purchaseConfirm?.price ?? 0) - appliedPromo.finalPrice)} SC with{' '}
              {appliedPromo.promo.code} ({appliedPromo.promo.discountPercent}% off)
            </p>
          )}
          {promoError && <p className="text-xs text-[var(--lg-danger-text)]">{promoError}</p>}
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(bundleConfirm)}
        title="Confirm Bundle Purchase"
        description={
          bundleConfirm
            ? `Spend ${bundleConfirm.bundlePrice} SkillCoins (save ${bundleConfirm.discountPercent}%) to unlock "${bundleConfirm.title}"? Your current balance is ${wallet?.balance ?? 0} SC.`
            : ''
        }
        confirmLabel={`Pay ${bundleConfirm?.bundlePrice ?? 0} SkillCoins`}
        busy={busyBundle}
        onConfirm={() => void handlePurchaseBundle()}
        onCancel={() => setBundleConfirm(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title="Delete Course"
        description={`Permanently delete "${deleteConfirm?.title}"? Existing enrollments will remain in the ledger.`}
        confirmLabel="Delete Course"
        tone="danger"
        onConfirm={() => void handleDeleteCourse()}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}

// -----------------------------------------------------------------------------
// Course Creator Modal (Gallery & Device Media Upload + Multi-Lesson Builder)
// -----------------------------------------------------------------------------
interface EditableLessonDraft extends LessonDraftInput {
  localKey: string;
}

function makeEmptyLessonDraft(index: number): EditableLessonDraft {
  return {
    localKey: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title: index === 0 ? 'Introduction & Studio Setup' : `Lesson ${index + 1} Topic`,
    contentType: 'video',
    mediaUrl: '',
    altMediaUrl: '',
    filename: '',
    durationLabel: '',
    notes: '',
    isFreePreview: index === 0,
    assets: [],
  };
}

function CourseCreatorModal({
  initial,
  pendingChangeReq,
  creatorId,
  creatorName,
  isAdmin,
  isOwner,
  categories,
  onClose,
  onSaved,
}: {
  initial: Course | null;
  pendingChangeReq: CourseChangeRequest | null;
  creatorId: string;
  creatorName: string;
  isAdmin: boolean;
  isOwner: boolean;
  categories: SkillCategory[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { showToast } = useToast();
  const [stableCourseId] = useState(() => initial?.id || makeId('course'));

  const isCourseCreator = Boolean(creatorId && (!initial || initial.creatorId === creatorId));
  const isEditingApprovedCourse = Boolean(initial && initial.status === 'approved');
  const requiresChangeApproval = Boolean(isEditingApprovedCourse && !isOwner);
  const seedFromPending =
    isEditingApprovedCourse && pendingChangeReq && pendingChangeReq.status === 'pending'
      ? pendingChangeReq
      : null;

  const [title, setTitle] = useState(seedFromPending?.title ?? initial?.title ?? '');
  const [description, setDescription] = useState(
    () =>
      parseCourseMetaFromDescription(seedFromPending?.description ?? initial?.description ?? '')
        .cleanDescription
  );
  const [category, setCategory] = useState(
    seedFromPending?.category ?? initial?.category ?? categories[0]?.name ?? 'Design & Typography'
  );
  const [level, setLevel] = useState<CourseLevel>(seedFromPending?.level ?? initial?.level ?? 'Beginner');
  const [price, setPrice] = useState<number>(seedFromPending?.price ?? initial?.price ?? 0);
  const [thumbnailUrl, setThumbnailUrl] = useState(
    seedFromPending?.thumbnailUrl ?? initial?.thumbnailUrl ?? GENERATED_IMAGES.designCraft
  );
  const [thumbnailName, setThumbnailName] = useState(
    (seedFromPending?.thumbnailUrl || initial?.thumbnailUrl) ? 'Current cover image' : 'Default studio cover'
  );
  const [previewVideoUrl, setPreviewVideoUrl] = useState(
    seedFromPending?.previewVideoUrl ?? initial?.previewVideoUrl ?? ''
  );
  const [previewVideoName, setPreviewVideoName] = useState(
    (seedFromPending?.previewVideoUrl || initial?.previewVideoUrl) ? 'Uploaded preview video' : ''
  );
  const [assetUrl] = useState(seedFromPending?.assetUrl ?? initial?.assetUrl ?? '');
  const [assetFilename] = useState(seedFromPending?.assetFilename ?? initial?.assetFilename ?? '');
  const [syllabusSummary, setSyllabusSummary] = useState(
    seedFromPending?.syllabusSummary ?? initial?.syllabusSummary ?? ''
  );
  const [saveAsDraft, setSaveAsDraft] = useState(initial?.status === 'draft');

  const [lessons, setLessons] = useState<EditableLessonDraft[]>([makeEmptyLessonDraft(0)]);
  const [loadingLessons, setLoadingLessons] = useState(Boolean(initial?.id));

  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useBodyScrollLock(true, onClose);

  useEffect(() => {
    if (!initial?.id) return;
    let active = true;
    setLoadingLessons(true);
    const loadLessons = async () => {
      if (seedFromPending) {
        const staged = await listCourseLessons(initial.id, true, 'courseChangeRequests', creatorId);
        if (staged.length > 0) return staged;
      }
      return listCourseLessons(initial.id, true, 'courses', creatorId);
    };
    loadLessons()
      .then((existing) => {
        if (!active) return;
        if (existing.length > 0) {
          setLessons(
            existing.map((l) => ({
              localKey: l.id,
              id: l.id,
              title: l.title,
              contentType: l.contentType,
              mediaUrl: l.mediaUrl,
              altMediaUrl: l.altMediaUrl || '',
              filename: l.filename,
              durationLabel: l.durationLabel,
              notes: l.notes,
              isFreePreview: l.isFreePreview,
              assets: l.assets || [],
            }))
          );
        } else {
          // Convert legacy asset/preview fields into editable Lesson 1 / Lesson 2 rows
          const seeded: EditableLessonDraft[] = [];
          if (initial.previewVideoUrl) {
            seeded.push({
              localKey: 'legacy_preview',
              title: 'Course Introduction & Preview',
              contentType: 'video',
              mediaUrl: initial.previewVideoUrl,
              altMediaUrl: '',
              filename: 'Preview video',
              durationLabel: 'Preview',
              notes: parseCourseMetaFromDescription(initial.description).cleanDescription,
              isFreePreview: true,
            });
          }
          if (initial.assetUrl) {
            seeded.push({
              localKey: 'legacy_asset',
              title: initial.assetFilename
                ? initial.assetFilename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ')
                : 'Core Studio Lesson',
              contentType: inferLessonTypeFromFilename(initial.assetFilename, initial.assetUrl),
              mediaUrl: initial.assetUrl,
              altMediaUrl: '',
              filename: initial.assetFilename,
              durationLabel: 'Main Lesson',
              notes:
                initial.syllabusSummary ||
                parseCourseMetaFromDescription(initial.description).cleanDescription,
              isFreePreview: initial.price === 0,
            });
          }
          setLessons(seeded.length > 0 ? seeded : [makeEmptyLessonDraft(0)]);
        }
      })
      .finally(() => {
        if (active) setLoadingLessons(false);
      });
    return () => {
      active = false;
    };
  }, [initial]);

  const handleCourseUpload = async (file: File, slot: 'thumbnail' | 'preview') => {
    setUploadError(null);
    setUploadingTarget(slot);
    setUploadPct(2);
    try {
      if (slot === 'thumbnail') {
        const thumbResult = await uploadThumbnailToSkillswpa(stableCourseId, file, setUploadPct);
        setThumbnailUrl(thumbResult.url);
        setThumbnailName(thumbResult.filename);
        showToast(
          `Uploaded cover "${thumbResult.filename}" to the server.`,
          'success'
        );
      } else {
        const uploaded = await uploadPrivateCourseFile(
          stableCourseId,
          file,
          title.trim(),
          setUploadPct
        );
        void saveCoursePrivateFileRecord(stableCourseId, uploaded).catch(() => {});
        setPreviewVideoUrl(uploaded.url);
        setPreviewVideoName(uploaded.displayName);
        const serverLabel = getStorageServerLabel(uploaded.releaseTag, uploaded.url);
        showToast(
          `Uploaded trailer "${uploaded.displayName}" to ${serverLabel}.`,
          'success'
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      setUploadError(msg);
      showToast(msg, 'error');
    } finally {
      setUploadingTarget(null);
      setUploadPct(0);
    }
  };

  const handleLessonMediaUpload = async (
    file: File,
    localKey: string,
    variant: 'primary' | 'alt'
  ) => {
    setUploadError(null);
    const targetKey = `${localKey}:${variant}`;
    setUploadingTarget(targetKey);
    setUploadPct(2);
    try {
      const uploaded = await uploadPrivateCourseFile(
        stableCourseId,
        file,
        title.trim(),
        setUploadPct
      );
      void saveCoursePrivateFileRecord(stableCourseId, uploaded).catch(() => {});
      setLessons((prev) =>
        prev.map((l) => {
          if (l.localKey !== localKey) return l;
          if (variant === 'alt') {
            return { ...l, altMediaUrl: uploaded.url };
          }
          const inferredType = inferLessonTypeFromFilename(uploaded.displayName || file.name, uploaded.url);
          const nextContentType =
            l.contentType === 'article' || inferredType === 'video' || inferredType === 'audio'
              ? inferredType
              : l.contentType;
          return {
            ...l,
            mediaUrl: uploaded.url,
            filename: uploaded.displayName || file.name,
            contentType: nextContentType,
          };
        })
      );
      const serverLabel = getStorageServerLabel(uploaded.releaseTag, uploaded.url);
      showToast(
        `Uploaded "${uploaded.displayName}" to ${serverLabel}.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lesson media upload failed.';
      setUploadError(msg);
      showToast(msg, 'error');
    } finally {
      setUploadingTarget(null);
      setUploadPct(0);
    }
  };

  const handleLessonAssetUpload = async (file: File, localKey: string) => {
    setUploadError(null);
    const targetKey = `${localKey}:asset`;
    setUploadingTarget(targetKey);
    setUploadPct(2);
    try {
      const uploaded = await uploadPrivateCourseFile(
        stableCourseId,
        file,
        title.trim(),
        setUploadPct
      );
      void saveCoursePrivateFileRecord(stableCourseId, uploaded).catch(() => {});
      const inferredType = inferLessonTypeFromFilename(uploaded.displayName, uploaded.url);
      const newAsset: LessonAsset = {
        id: `asset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: uploaded.displayName || file.name,
        url: uploaded.url,
        size: uploaded.size || file.size,
        type: inferredType,
      };
      setLessons((prev) =>
        prev.map((l) => {
          if (l.localKey !== localKey) return l;
          const currentAssets = l.assets || [];
          if (currentAssets.length >= 10) {
            throw new Error('Maximum 10 assets per lesson reached.');
          }
          return {
            ...l,
            assets: [...currentAssets, newAsset],
          };
        })
      );
      showToast(
        `Added asset "${uploaded.displayName}" to the server.`,
        'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Asset upload failed.';
      setUploadError(msg);
      showToast(msg, 'error');
    } finally {
      setUploadingTarget(null);
      setUploadPct(0);
    }
  };

  const removeLessonAsset = (localKey: string, assetId: string) => {
    setLessons((prev) =>
      prev.map((l) => {
        if (l.localKey !== localKey) return l;
        return {
          ...l,
          assets: (l.assets || []).filter((a) => a.id !== assetId),
        };
      })
    );
  };

  const updateLesson = (localKey: string, patch: Partial<EditableLessonDraft>) => {
    setLessons((prev) => prev.map((l) => (l.localKey === localKey ? { ...l, ...patch } : l)));
  };

  const moveLesson = (index: number, delta: -1 | 1) => {
    setLessons((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (price < 0 || price > SKILLCOIN_RULES.MAX_COURSE_PRICE) {
      showToast('Course price must be 0 (free) or between 1 and 50 SkillCoins.', 'error');
      return;
    }
    const validLessons = lessons.filter((l) => l.title.trim().length >= 2);
    if (validLessons.length === 0) {
      showToast('Add at least Lesson 1 with a title so learners can view your course inside the website.', 'error');
      return;
    }
    setSaving(true);
    try {
      const generatedSyllabus = validLessons
        .map((l, idx) => `Lesson ${idx + 1}: ${l.title.trim()}`)
        .join(' · ')
        .slice(0, 2000);

      if (requiresChangeApproval && initial) {
        await submitCourseChangeRequest({
          courseId: initial.id,
          creatorId,
          creatorName,
          title,
          description,
          category,
          level,
          price,
          thumbnailUrl,
          previewVideoUrl,
          assetUrl,
          assetFilename,
          syllabusSummary: syllabusSummary.trim() || generatedSyllabus,
          lessons: validLessons,
        });
        showToast(
          'Edit request sent to Owner & Admins. Learners will continue seeing the unchanged course until approved.',
          'success'
        );
        await onSaved();
        return;
      }

      const keepApproved = Boolean(initial && initial.status === 'approved' && isOwner && isAdmin);
      const status: CourseStatus = saveAsDraft ? 'draft' : keepApproved ? 'approved' : 'pending';

      const courseId = await createOrUpdateCourse({
        courseId: stableCourseId,
        isNew: !initial?.id,
        creatorId,
        creatorName,
        title,
        description,
        category,
        level,
        price,
        thumbnailUrl,
        previewVideoUrl,
        assetUrl,
        assetFilename,
        syllabusSummary: syllabusSummary.trim() || generatedSyllabus,
        status,
      });

      await syncCourseLessons(courseId, creatorId, validLessons, !initial?.id);

      showToast(
        saveAsDraft
          ? 'Course & lessons saved as private draft (hidden from other users).'
          : status === 'approved'
          ? 'Approved course & lessons updated.'
          : 'Approval request sent to Owner & Admins. Nobody else can see, view, or buy this course until approved.',
        'success'
      );
      await onSaved();
    } catch (err) {
      showToast(formatCourseError(err, 'Unable to save course.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        requiresChangeApproval
          ? 'Request course changes'
          : initial
          ? 'Manage course and lessons'
          : 'Publish a course'
      }
      onClick={onClose}
      className="ss-modal-overlay"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="lg-modal ss-modal-frame max-w-4xl rounded-[24px]"
      >
        {/* Sticky Editorial Header */}
        <header className="shrink-0 border-b border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-4 sm:px-7 sm:py-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[var(--brand-pine)]">
                {requiresChangeApproval
                  ? 'Live edit request'
                  : initial
                  ? 'Creator studio'
                  : 'New course'}
              </p>
              <h2 className="mt-0.5 font-serif-display text-xl font-semibold tracking-tight text-[var(--text-espresso)] sm:text-2xl">
                {requiresChangeApproval
                  ? 'Request Course Changes'
                  : initial
                  ? 'Manage Course & Lessons'
                  : 'Publish a Course'}
              </h2>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-[var(--text-umber)]">
                Add lessons, upload videos or PDFs, and attach course files. Everything stays organized inside SkillSwap.
              </p>
              {(isAdmin || isOwner) && initial?.id && (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(initial.id);
                    showToast(`Copied Course ID: ${initial.id}`, 'info');
                  }}
                  title="Copy Course ID"
                  className="font-mono-tabular mt-2 inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)] transition-colors hover:text-[var(--text-espresso)]"
                >
                  <Copy className="h-3 w-3 text-[var(--brand-pine)]" />
                  <span>ID: {initial.id}</span>
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close course editor"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] text-[var(--text-umber)] transition-colors hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Clean Body (Whitespace & Hairlines — No Nested Box Soup) */}
        <div className="min-w-0 flex-1 space-y-8 overflow-x-hidden overflow-y-auto px-4 py-5 sm:px-7 sm:py-6">
          {(requiresChangeApproval || uploadError) && (
            <div className="space-y-2.5">
              {requiresChangeApproval && (
                <div className="rounded-2xl border border-[var(--lg-info-border)] bg-[var(--lg-info-bg)] px-4 py-3 text-xs text-[var(--text-espresso)]">
                  <p className="font-semibold text-[var(--brand-pine)]">
                    {seedFromPending ? 'Editing your pending change request' : 'Live course change approval'}
                  </p>
                  <p className="mt-0.5 text-[var(--text-umber)]">
                    Learners continue seeing the current approved version until the Owner or an Admin approves your changes.
                  </p>
                </div>
              )}

              {uploadError && (
                <div className="rounded-2xl border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] px-4 py-3 text-xs text-[var(--lg-danger-text)]">
                  {uploadError}
                </div>
              )}
            </div>
          )}

          {/* Section 1: Course Details */}
          <section className="space-y-4">
            <h3 className="font-serif-display border-b border-[var(--lg-border)] pb-2.5 text-base font-semibold text-[var(--text-espresso)]">
              Course details
            </h3>

            <div>
              <label className="block text-xs font-medium text-[var(--text-umber)]">Course title</label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Ceramic Glaze Chemistry for Studio Potters"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)]"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)]"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">Level</label>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as CourseLevel)}
                  className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)]"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-umber)]">Price (0–50 SC)</label>
                <input
                  type="number"
                  min={0}
                  max={50}
                  required
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="font-mono-tabular mt-1.5 min-h-[44px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-umber)]">Description</label>
              <textarea
                required
                minLength={10}
                maxLength={2400}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What will learners build or understand after finishing this course?"
                className="mt-1.5 w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text-espresso)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-umber)]">
                Syllabus summary <span className="font-normal text-[var(--text-muted)]">(optional — auto-built from lessons)</span>
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                value={syllabusSummary}
                onChange={(e) => setSyllabusSummary(e.target.value)}
                placeholder="Lesson 1: Foundations · Lesson 2: Guided Walkthrough..."
                className="mt-1.5 w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--text-espresso)]"
              />
            </div>
          </section>

          {/* Section 2: Cover & Trailer Media */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--lg-border)] pb-2.5">
              <h3 className="font-serif-display text-base font-semibold text-[var(--text-espresso)]">
                Cover &amp; trailer
              </h3>
              <span className="text-xs text-[var(--text-muted)]">Direct device upload</span>
            </div>

            <div className="divide-y divide-[var(--lg-border)]">
              {/* Cover row */}
              <div className="flex flex-col gap-3.5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3.5">
                  <img
                    src={thumbnailUrl || GENERATED_IMAGES.designCraft}
                    alt={title ? `Course cover preview for ${title}` : 'Course cover image preview'}
                    referrerPolicy="no-referrer"
                    className="aspect-[16/10] w-24 shrink-0 rounded-xl bg-[var(--lg-surface-subtle)] object-cover sm:w-28"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--text-espresso)]">Cover image</p>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">{thumbnailName}</p>
                  </div>
                </div>
                {isCourseCreator && (
                  <label className="inline-flex min-h-[42px] w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] sm:w-auto">
                    <Upload className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                    <span>{uploadingTarget === 'thumbnail' ? `Uploading ${uploadPct}%` : 'Choose image'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingTarget !== null}
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (f) void handleCourseUpload(f, 'thumbnail');
                      }}
                    />
                  </label>
                )}
              </div>

              {/* Trailer row */}
              <div className="space-y-3 py-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[var(--text-espresso)]">
                      Intro trailer <span className="text-xs font-normal text-[var(--text-muted)]">(optional)</span>
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                      {previewVideoUrl
                        ? previewVideoName || 'Intro video uploaded'
                        : 'Plays inside the protected player with quality & speed controls'}
                    </p>
                  </div>
                  <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
                    {previewVideoUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewVideoUrl('');
                          setPreviewVideoName('');
                        }}
                        className="min-h-[42px] rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] px-4 py-2 text-xs font-medium text-[var(--lg-danger-text)] hover:opacity-90"
                      >
                        Remove
                      </button>
                    )}
                    {isCourseCreator && (
                      <label className="inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] sm:flex-initial">
                        <Upload className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                        <span>
                          {uploadingTarget === 'preview'
                            ? `Uploading ${uploadPct}%`
                            : previewVideoUrl
                            ? 'Replace trailer'
                            : 'Upload trailer'}
                        </span>
                        <input
                          type="file"
                          accept="video/*"
                          disabled={uploadingTarget !== null}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void handleCourseUpload(f, 'preview');
                          }}
                        />
                      </label>
                    )}
                  </div>
                </div>
                {previewVideoUrl && uploadingTarget !== 'preview' && (
                  <ProtectedVideoPlayer
                    src={previewVideoUrl}
                    poster={thumbnailUrl}
                    title="Course Intro Trailer"
                    compact
                  />
                )}
              </div>
            </div>

            {uploadingTarget && (uploadingTarget === 'thumbnail' || uploadingTarget === 'preview') && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[var(--text-umber)]">
                  <span>Uploading media...</span>
                  <span className="font-mono-tabular font-semibold text-[var(--brand-pine)]">{uploadPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
                  <div
                    className="h-full rounded-full bg-[#00D68F] transition-all duration-150"
                    style={{ width: `${Math.max(4, Math.min(100, uploadPct))}%` }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Section 3: Private Course Files (Uploader) */}
          <CourseFilesManager
            courseId={stableCourseId}
            courseTitle={title}
            coursePrice={price}
            courseStatus={initial?.status || 'draft'}
            mode="creator"
            canUpload={isCourseCreator}
            canDelete={Boolean(isCourseCreator || isAdmin || isOwner)}
            canDownload={Boolean(isCourseCreator || isAdmin || isOwner)}
          />

          {/* Section 4: Multi-Lesson Curriculum Builder */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--lg-border)] pb-3">
              <div>
                <h3 className="font-serif-display text-base font-semibold text-[var(--text-espresso)]">
                  Lessons ({lessons.length})
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-umber)]">
                  Build structured lessons rendered inside the SkillSwap classroom.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLessons((prev) => [...prev, makeEmptyLessonDraft(prev.length)])}
                className="inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-4 py-1.5 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add lesson {lessons.length + 1}</span>
              </button>
            </div>

            {loadingLessons ? (
              <div className="h-32 animate-pulse rounded-2xl bg-[var(--lg-surface-subtle)]" />
            ) : (
              <div className="divide-y divide-[var(--lg-border)]">
                {lessons.map((lesson, idx) => {
                  const isUploadingPrimary = uploadingTarget === `${lesson.localKey}:primary`;
                  const isUploadingAlt = uploadingTarget === `${lesson.localKey}:alt`;
                  const isUploadingAsset = uploadingTarget === `${lesson.localKey}:asset`;
                  return (
                    <div key={lesson.localKey} className="space-y-4 py-5 first:pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="font-mono-tabular flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--lg-surface-subtle)] text-xs font-semibold text-[var(--brand-pine)]">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="text-sm font-semibold text-[var(--text-espresso)]">
                            Lesson {idx + 1}
                          </span>
                          {(isAdmin || isOwner) && lesson.id && (
                            <button
                              type="button"
                              onClick={() => {
                                void navigator.clipboard.writeText(lesson.id!);
                                showToast(`Copied Lesson ID: ${lesson.id}`, 'info');
                              }}
                              title="Copy Lesson ID"
                              className="font-mono-tabular inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-espresso)]"
                            >
                              <Copy className="h-3 w-3" />
                              <span className="max-w-[140px] truncate">{lesson.id}</span>
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveLesson(idx, -1)}
                            aria-label={`Move Lesson ${idx + 1} up`}
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)] disabled:opacity-35"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === lessons.length - 1}
                            onClick={() => moveLesson(idx, 1)}
                            aria-label={`Move Lesson ${idx + 1} down`}
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--lg-border)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)] disabled:opacity-35"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          {lessons.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setLessons((prev) => prev.filter((item) => item.localKey !== lesson.localKey))
                              }
                              aria-label={`Remove Lesson ${idx + 1}`}
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] text-[var(--lg-danger-text)] hover:opacity-90"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-[var(--text-umber)]">
                            Lesson title
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={120}
                            value={lesson.title}
                            onChange={(e) => updateLesson(lesson.localKey, { title: e.target.value })}
                            placeholder={`Lesson ${idx + 1} title`}
                            className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-sm text-[var(--text-espresso)]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[var(--text-umber)]">
                            Format
                          </label>
                          <select
                            value={lesson.contentType}
                            onChange={(e) =>
                              updateLesson(lesson.localKey, {
                                contentType: e.target.value as LessonContentType,
                              })
                            }
                            className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3 py-2 text-xs font-medium text-[var(--text-espresso)]"
                          >
                            <option value="video">Video Lesson</option>
                            <option value="article">Written Lesson</option>
                            <option value="document">Document / PDF</option>
                            <option value="image">Visual Plate / Image</option>
                            <option value="audio">Audio Walkthrough</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-[var(--text-umber)]">
                            Duration <span className="font-normal text-[var(--text-muted)]">(optional)</span>
                          </label>
                          <input
                            type="text"
                            maxLength={40}
                            value={lesson.durationLabel}
                            onChange={(e) =>
                              updateLesson(lesson.localKey, { durationLabel: e.target.value })
                            }
                            placeholder="e.g. 08:30 or 6 min read"
                            className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2 text-xs text-[var(--text-espresso)]"
                          />
                        </div>

                        <div className="flex items-end pb-2">
                          <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--text-espresso)]">
                            <input
                              type="checkbox"
                              checked={lesson.isFreePreview}
                              onChange={(e) =>
                                updateLesson(lesson.localKey, { isFreePreview: e.target.checked })
                              }
                              className="h-4 w-4 rounded accent-[#00D68F]"
                            />
                            <span>Allow as free preview lesson</span>
                          </label>
                        </div>
                      </div>

                      {lesson.contentType !== 'article' && (
                        <div className="space-y-3 rounded-2xl bg-[var(--lg-surface-subtle)] p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[var(--text-espresso)]">
                                {lesson.contentType === 'video'
                                  ? 'Lesson video stream'
                                  : lesson.contentType === 'audio'
                                  ? 'Lesson audio file'
                                  : lesson.contentType === 'image'
                                  ? 'Lesson study image'
                                  : 'In-site PDF / document'}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]">
                                {lesson.mediaUrl
                                  ? lesson.filename || 'Media attached'
                                  : 'Upload from your device — streams inside SkillSwap'}
                              </p>
                            </div>
                            <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
                              {lesson.mediaUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateLesson(lesson.localKey, {
                                      mediaUrl: '',
                                      filename: '',
                                      altMediaUrl: '',
                                    })
                                  }
                                  className="min-h-[40px] rounded-full border border-[var(--lg-danger-border)] bg-[var(--lg-danger-bg)] px-3.5 py-1.5 text-xs font-medium text-[var(--lg-danger-text)] hover:opacity-90"
                                >
                                  Clear
                                </button>
                              )}
                              <label className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-1.5 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)] sm:flex-initial">
                                {lesson.contentType === 'video' ? (
                                  <Video className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                                ) : (
                                  <Upload className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                                )}
                                <span>
                                  {isUploadingPrimary
                                    ? `Uploading ${uploadPct}%`
                                    : lesson.mediaUrl
                                    ? 'Replace'
                                    : 'Upload media'}
                                </span>
                                <input
                                  type="file"
                                  accept={
                                    lesson.contentType === 'video'
                                      ? 'video/*'
                                      : lesson.contentType === 'audio'
                                      ? 'audio/*'
                                      : lesson.contentType === 'image'
                                      ? 'image/*'
                                      : '.pdf,.txt,.md,.doc,.docx,.ppt,.pptx'
                                  }
                                  disabled={uploadingTarget !== null}
                                  className="hidden"
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    e.target.value = '';
                                    if (f) void handleLessonMediaUpload(f, lesson.localKey, 'primary');
                                  }}
                                />
                              </label>
                            </div>
                          </div>

                          {(isUploadingPrimary || isUploadingAlt) && (
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--lg-border)]">
                              <div
                                className="h-full rounded-full bg-[#00D68F] transition-all duration-150"
                                style={{ width: `${Math.max(4, Math.min(100, uploadPct))}%` }}
                              />
                            </div>
                          )}

                          {lesson.contentType === 'video' && lesson.mediaUrl && (
                            <div className="space-y-2.5 border-t border-[var(--lg-border)] pt-3">
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <p className="text-xs text-[var(--text-umber)]">
                                  {lesson.altMediaUrl
                                    ? 'Data-Saver (480p) stream attached'
                                    : 'Optional: add a 480p Data-Saver stream for adaptive quality'}
                                </p>
                                <label className="inline-flex min-h-[38px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]">
                                  <Upload className="h-3 w-3 text-[var(--brand-pine)]" />
                                  <span>
                                    {isUploadingAlt
                                      ? `Uploading ${uploadPct}%`
                                      : lesson.altMediaUrl
                                      ? 'Replace 480p'
                                      : 'Add 480p'}
                                  </span>
                                  <input
                                    type="file"
                                    accept="video/*"
                                    disabled={uploadingTarget !== null}
                                    className="hidden"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      e.target.value = '';
                                      if (f) void handleLessonMediaUpload(f, lesson.localKey, 'alt');
                                    }}
                                  />
                                </label>
                              </div>

                              <ProtectedVideoPlayer
                                src={lesson.mediaUrl}
                                altSrc={lesson.altMediaUrl}
                                poster={thumbnailUrl}
                                title={`Lesson ${idx + 1}: ${lesson.title}`}
                                compact
                              />
                            </div>
                          )}
                        </div>
                      )}

                      {/* Attached Study Assets */}
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-umber)]">
                            <Paperclip className="h-3.5 w-3.5 text-[var(--brand-pine)]" />
                            <span>Study assets ({lesson.assets?.length || 0}/10)</span>
                          </p>
                          {(lesson.assets?.length || 0) < 10 && (
                            <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-1 text-xs font-medium text-[var(--text-espresso)] hover:bg-[var(--lg-surface-hover)]">
                              <Upload className="h-3 w-3 text-[var(--brand-pine)]" />
                              <span>
                                {isUploadingAsset ? `Uploading ${uploadPct}%` : 'Attach file'}
                              </span>
                              <input
                                type="file"
                                disabled={uploadingTarget !== null}
                                className="hidden"
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  e.target.value = '';
                                  if (f) void handleLessonAssetUpload(f, lesson.localKey);
                                }}
                              />
                            </label>
                          )}
                        </div>

                        {lesson.assets && lesson.assets.length > 0 && (
                          <div className="divide-y divide-[var(--lg-border)] rounded-xl border border-[var(--lg-border)] px-3">
                            {lesson.assets.map((asset, aIdx) => (
                              <div
                                key={asset.id || aIdx}
                                className="flex items-center justify-between gap-2.5 py-2 text-xs text-[var(--text-espresso)]"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                  <span className="font-mono-tabular text-[11px] font-semibold text-[var(--brand-pine)]">
                                    {String(aIdx + 1).padStart(2, '0')}
                                  </span>
                                  <span className="truncate font-medium">{asset.name}</span>
                                  <span className="hidden shrink-0 text-[11px] text-[var(--text-muted)] sm:inline">
                                    {asset.type ? `${asset.type}` : 'file'}
                                    {asset.size ? ` · ${(asset.size / (1024 * 1024)).toFixed(1)} MB` : ''}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeLessonAsset(lesson.localKey, asset.id)}
                                  aria-label={`Remove asset ${asset.name}`}
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[var(--text-umber)]">
                          Reading notes &amp; instructions
                        </label>
                        <textarea
                          rows={3}
                          maxLength={15000}
                          value={lesson.notes}
                          onChange={(e) => updateLesson(lesson.localKey, { notes: e.target.value })}
                          placeholder="Write step-by-step instructions, key takeaways, or reading text for this lesson..."
                          className="mt-1.5 w-full rounded-xl border border-[var(--lg-input-border)] bg-[var(--lg-input-bg)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-espresso)]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {!saveAsDraft && (
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              {requiresChangeApproval
                ? 'Submitting sends your proposed changes to the Owner and Admins. The previous approved version stays live until approved.'
                : 'New courses enter the moderation queue before appearing in the marketplace.'}
            </p>
          )}
        </div>

        {/* Sticky Footer */}
        <footer className="shrink-0 border-t border-[var(--lg-border)] bg-[var(--lg-surface)] px-4 py-3.5 sm:px-7">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {!requiresChangeApproval ? (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-umber)]">
                <input
                  type="checkbox"
                  checked={saveAsDraft}
                  onChange={(e) => setSaveAsDraft(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#00D68F]"
                />
                <span>Save as private draft</span>
              </label>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">Sends for moderator review</span>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-full border border-[var(--lg-border)] px-5 py-2 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)] sm:text-sm"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingTarget !== null}
                className="min-h-[42px] whitespace-nowrap rounded-full bg-[var(--lg-cta-bg)] px-6 py-2 text-xs font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-50 sm:text-sm"
              >
                {saving
                  ? 'Saving...'
                  : requiresChangeApproval
                  ? seedFromPending
                    ? 'Update request'
                    : 'Request approval'
                  : saveAsDraft
                  ? 'Save draft'
                  : initial
                  ? 'Resubmit course'
                  : 'Submit course'}
              </button>
            </div>
          </div>
        </footer>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
