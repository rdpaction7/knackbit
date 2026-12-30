import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  Award,
  Check,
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
import {
  DEFAULT_CATEGORIES,
  GENERATED_IMAGES,
  SKILLCOIN_RULES,
} from '@/src/lib/constants';
import { EMBEDDED_COURSES, isEmbeddedCourseId } from '@/src/lib/embeddedCourses';
import { parseCourseMetaFromDescription } from '@/src/lib/courseMeta';
import {
  getPrivateCourseStorageStatus,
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
  CourseChangeRequest,
  CourseLevel,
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
  const [search, setSearch] = useState(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('q') || '';
  });
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [priceFilter, setPriceFilter] = useState<'all' | 'free' | 'paid'>('all');
  const [sortBy, setSortBy] = useState<'popular' | 'price-asc' | 'price-desc'>('popular');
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

  const loadAll = async () => {
    setLoading(true);
    try {
      const [cList, catList, eList, crList, badges, ratings] = await Promise.all([
        listApprovedCourses(user?.uid),
        listCategories(),
        user ? listUserEnrollments(user.uid) : Promise.resolve([]),
        user ? listCreatorCourseChangeRequests(user.uid) : Promise.resolve([]),
        listVerifiedMemberBadges(),
        listPublicRatings(),
      ]);
      setCourses(cList);
      setCategories(catList);
      setEnrollments(eList);
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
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
    void loadAll();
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

  const marketplaceCourses = combinedCourses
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
    })
    .sort((a, b) => {
      if (sortBy === 'price-asc') return a.price - b.price;
      if (sortBy === 'price-desc') return b.price - a.price;
      return (b.enrollmentsCount || 0) - (a.enrollmentsCount || 0);
    });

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
      await enrollOrPurchaseCourse(course.id, user.uid);
      showToast(
        course.price === 0
          ? `Enrolled in "${course.title}" for free.`
          : `Purchased "${course.title}" for ${course.price} SkillCoins.`,
        'success'
      );
      setPurchaseConfirm(null);
      await loadAll();
      await refreshUserData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Enrollment failed.', 'error');
    } finally {
      setBusyEnroll(false);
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
          <p className="text-xs font-medium text-[#8C6239]">Curriculum</p>
          <h1
            className="mt-2 font-semibold leading-[1.06] tracking-[-0.035em] text-[#231B15]"
            style={{ fontSize: 'clamp(2.2rem, 4.5vw, 3.25rem)' }}
          >
            Courses.
          </h1>
          <p className="mt-2 max-w-lg text-[15px] text-[#5E5044]">
            Open lessons and creator-published classes (1–50 SC) — or{' '}
            <a
              href="/discover"
              onClick={(e) => navigateSpaLink(e, '/discover')}
              className="font-medium text-[#8C6239] underline-offset-4 hover:underline"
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
          className="inline-flex min-h-[42px] w-full shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#231B15] px-6 py-2 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25] sm:w-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Publish course
        </button>
      </header>

      {/* Clean Underline Tab Navigation */}
      <div className="mt-10 flex flex-col gap-5 border-b border-[#E2D8C8] pb-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-6 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('marketplace')}
            className={`relative shrink-0 whitespace-nowrap pb-1 text-sm font-medium transition-colors ${
              tab === 'marketplace' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            Browse All
            {tab === 'marketplace' && (
              <span className="absolute -bottom-[17px] left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('enrolled')}
            className={`relative shrink-0 whitespace-nowrap pb-1 text-sm font-medium transition-colors ${
              tab === 'enrolled' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            Library ({enrolledCoursesList.length})
            {tab === 'enrolled' && (
              <span className="absolute -bottom-[17px] left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`relative shrink-0 whitespace-nowrap pb-1 text-sm font-medium transition-colors ${
              tab === 'manage' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
            }`}
          >
            Manage ({myCreatedCourses.length})
            {tab === 'manage' && (
              <span className="absolute -bottom-[17px] left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
            )}
          </button>
        </div>

        {tab === 'marketplace' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#847566]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search courses"
                aria-label="Search courses"
                className="min-h-[36px] w-full rounded-full border border-[#E2D8C8] bg-[#FAF7F2] py-1.5 pl-8 pr-3 text-xs text-[#231B15] focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="min-h-[36px] rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1 text-xs font-medium text-[#231B15]"
            >
              <option value="All">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>{c.name}</option>
              ))}
            </select>

            <select
              aria-label="Filter by price"
              value={priceFilter}
              onChange={(e) => setPriceFilter(e.target.value as 'all' | 'free' | 'paid')}
              className="min-h-[36px] rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1 text-xs font-medium text-[#231B15]"
            >
              <option value="all">All prices</option>
              <option value="free">Free</option>
              <option value="paid">Paid</option>
            </select>

            <select
              aria-label="Sort courses"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'popular' | 'price-asc' | 'price-desc')}
              className="min-h-[36px] rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1 text-xs font-medium text-[#231B15]"
            >
              <option value="popular">Popular</option>
              <option value="price-asc">Price: Low</option>
              <option value="price-desc">Price: High</option>
            </select>
          </div>
        )}
      </div>



      {/* Course Lists */}
      {loading ? (
        <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-72 animate-pulse rounded-xl border border-[#E2D8C8] bg-[#F3EDE2]/60" />
          ))}
        </div>
      ) : tab === 'marketplace' ? (
        marketplaceCourses.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
            <p className="font-serif-display text-xl text-[#231B15]">No courses match these filters</p>
            <p className="mt-1 text-sm text-[#5E5044]">Try broadening your search or category filter.</p>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E5044]">
              <span className="font-mono-tabular">
                Showing {Math.min(visibleCount, marketplaceCourses.length)} of {marketplaceCourses.length} courses
              </span>
              {marketplaceCourses.length > visibleCount && (
                <button
                  type="button"
                  onClick={() => setVisibleCount(marketplaceCourses.length)}
                  className="font-medium text-[#8C6239] underline decoration-[#8C6239]/40 underline-offset-4 hover:text-[#231B15]"
                >
                  Show all {marketplaceCourses.length}
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
              {marketplaceCourses.slice(0, visibleCount).map((course) => {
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
                    className="aspect-[16/10] w-full overflow-hidden rounded-2xl bg-[#F3EDE2] text-left"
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
                      <p className="text-xs text-[#847566]">
                        <span>{course.category}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{course.level}</span>
                        {enrolled && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="font-medium text-[#4E5D42]">Enrolled</span>
                          </>
                        )}
                      </p>
                      <h2 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-[#231B15]">
                        <button
                          type="button"
                          onClick={() => void handleOpenCourse(course)}
                          className="text-left transition-colors hover:text-[#8C6239]"
                        >
                          {course.title}
                        </button>
                      </h2>

                      {((isAdmin || isOwner) || approvedByFromDesc) && (
                        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#847566]">
                          {(isAdmin || isOwner) && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleCopyCourseId(course.id);
                              }}
                              title="Copy Course ID"
                              className="font-mono-tabular inline-flex items-center gap-1 text-[#8C6239] hover:text-[#231B15]"
                            >
                              {copiedCourseId === course.id ? (
                                <Check className="h-3 w-3 text-[#4E5D42]" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              <span>{course.id}</span>
                            </button>
                          )}
                          {approvedByFromDesc && (
                            <span className="text-[#4E5D42]">
                              Verified by {approvedByFromDesc}
                            </span>
                          )}
                        </div>
                      )}

                      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-[#5E5044]">{cleanDescription}</p>
                    </div>

                    <div>
                      {(isAdmin || isOwner) && !isEmbeddedCourseId(course.id) && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E2D8C8]/60 pt-2.5 text-[10px]">
                          <span className="font-semibold text-[#8C6239]">Admin:</span>
                          {course.status !== 'approved' && (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  const approver = isOwner ? 'Owner' : (profile?.displayName || user?.email || 'Admin');
                                  await adminSetCourseStatus(course.id, 'approved', approver);
                                  showToast(`Approved "${course.title}".`, 'success');
                                  await loadAll();
                                }}
                                className="rounded-full bg-[#4E5D42] px-2.5 py-0.5 font-medium text-white hover:bg-[#3F4D34]"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await adminSetCourseStatus(course.id, 'rejected');
                                  showToast(`Denied "${course.title}".`, 'info');
                                  await loadAll();
                                }}
                                className="rounded-full border border-[#C86D51]/40 bg-[#FDF3EF] px-2.5 py-0.5 font-medium text-[#A1452C] hover:bg-[#F9E3DA]"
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
                              await loadAll();
                            }}
                            className="rounded-full border border-[#E2D8C8] px-2.5 py-0.5 text-[#5E5044] hover:bg-[#F3EDE2]"
                          >
                            Suspend
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteConfirm(course)}
                            className="rounded-full border border-[#C86D51]/40 px-2.5 py-0.5 text-[#A1452C] hover:bg-[#FDF3EF]"
                          >
                            Delete
                          </button>
                        </div>
                      )}

                      <div className="mt-4 flex items-center justify-between border-t border-[#E2D8C8]/70 pt-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <MemberAvatar
                            name={course.creatorName}
                            seed={course.creatorId}
                            size={24}
                            interactive={false}
                          />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1 text-xs font-medium text-[#231B15]">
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
                            <p className="font-mono-tabular flex flex-wrap items-center gap-1.5 truncate text-[11px] text-[#847566]">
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
                          className="shrink-0 rounded-full bg-[#231B15] px-4 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
                        >
                          {isOwnerUser ? 'Manage' : enrolled ? 'Open' : course.price === 0 ? 'Free' : `${course.price} SC`}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
            </div>

            {marketplaceCourses.length > visibleCount && (
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + 24)}
                  className="min-h-[42px] rounded-lg border border-[#E2D8C8] bg-[#FFFDF9] px-5 py-2 text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2]"
                >
                  Load {Math.min(24, marketplaceCourses.length - visibleCount)} more courses
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleCount(marketplaceCourses.length)}
                  className="min-h-[42px] rounded-lg bg-[#231B15] px-5 py-2 text-xs font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
                >
                  Show all ({marketplaceCourses.length})
                </button>
              </div>
            )}
          </div>
        )
      ) : tab === 'enrolled' ? (
        !user ? (
          <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
            <p className="font-serif-display text-xl text-[#231B15]">Sign in to view your enrolled library</p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="mt-4 rounded-lg bg-[#231B15] px-4 py-2 text-sm font-medium text-white"
            >
              Sign In
            </button>
          </div>
        ) : enrolledCoursesList.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
            <p className="font-serif-display text-xl text-[#231B15]">Your library is empty</p>
            <p className="mt-1 text-sm text-[#5E5044]">Enroll in any free or SkillCoin course to access its studio materials.</p>
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {enrolledCoursesList.map((course) => (
              <article key={course.id} className="overflow-hidden rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5">
                <p className="text-xs text-[#4E5D42] font-medium">Enrolled · {course.category}</p>
                <h2 className="mt-1.5 font-serif-display text-xl font-semibold text-[#231B15]">{course.title}</h2>
                <p className="mt-1 text-xs text-[#5E5044]">By {course.creatorName}</p>
                <button
                  type="button"
                  onClick={() => void handleOpenCourse(course)}
                  className="mt-4 rounded-lg bg-[#231B15] px-4 py-2 text-xs font-medium text-white"
                >
                  Open Course Materials
                </button>
              </article>
            ))}
          </div>
        )
      ) : (
        /* Manage Courses Tab (Course Owners) */
        !user || isDemo ? (
          <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
            <p className="font-serif-display text-xl text-[#231B15]">Creator Studio requires a signed-in account</p>
            <p className="mt-1 text-sm text-[#5E5044]">Demo Explorer cannot publish or manage courses.</p>
          </div>
        ) : myCreatedCourses.length === 0 ? (
          <div className="mt-10 rounded-2xl border border-[#E2D8C8] bg-[#FFFDF9] p-10 text-center">
            <p className="font-serif-display text-xl text-[#231B15]">No published courses yet</p>
            <p className="mt-1 text-sm text-[#5E5044]">Publish a course and earn 1 SkillCoin for every 50 unique views.</p>
            <button
              type="button"
              onClick={() => {
                setEditingCourse(null);
                setShowCreatorModal(true);
              }}
              className="mt-4 rounded-lg bg-[#231B15] px-4 py-2 text-sm font-medium text-white"
            >
              Create Your First Course
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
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
                  className="flex flex-col justify-between gap-4 rounded-xl border border-[#E2D8C8] bg-[#FFFDF9] p-5 md:flex-row md:items-center"
                >
                  <div>
                    <p className="text-xs text-[#847566]">
                      Status:{' '}
                      <span className="font-semibold text-[#8C6239]">
                        {course.status === 'pending'
                          ? 'pending approval (hidden from others)'
                          : course.status === 'draft'
                          ? 'draft (hidden from others)'
                          : course.status}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{course.price === 0 ? 'Free' : `${course.price} SC`}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono-tabular">
                        {course.uniqueViewsCount} unique views ({course.rewardedMilestones} coins claimed)
                      </span>
                    </p>
                    <h2 className="mt-1 font-serif-display text-xl font-semibold text-[#231B15]">{course.title}</h2>
                    {(isAdmin || isOwner) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyCourseId(course.id)}
                          title="Click to copy Course ID for admin commands (/approvecourse, /suspendcourse, /deletecourse, /denycourse)"
                          className="font-mono-tabular inline-flex items-center gap-1 rounded border border-[#8C6239]/40 bg-[#F3EDE2] px-2 py-0.5 text-[10px] font-semibold text-[#8C6239] transition-colors hover:bg-[#EAE1D2]"
                        >
                          {copiedCourseId === course.id ? (
                            <Check className="h-3 w-3 text-[#4E5D42]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>ID: {course.id}</span>
                        </button>
                      </div>
                    )}
                    {hasPendingEdit && (
                      <p className="mt-1.5 text-xs font-medium text-[#8C6239]">
                        Edit request pending Owner &amp; Admin review — learners still see the unchanged live version until approved.
                      </p>
                    )}
                    {hasDeclinedEdit && (
                      <p className="mt-1.5 text-xs text-[#A1452C]">
                        Last edit request was declined{changeReq.reviewNote ? ` (${changeReq.reviewNote})` : ''}. The previous approved course remains live.
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!eligible}
                      onClick={() => void handleClaimCreatorReward(course)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#4E5D42]/40 bg-[#F2F5EE] px-3 py-1.5 text-xs font-medium text-[#324028] disabled:opacity-45"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {eligible ? 'Claim +1 SC Milestone' : `${course.uniqueViewsCount}/${requiredViews} Views`}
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
                          className="rounded-lg border border-[#8C6239]/40 bg-[#F3EDE2] px-3 py-1.5 text-xs font-medium text-[#8C6239] hover:bg-[#EAE1D2]"
                        >
                          Preview Pending Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await discardCourseChangeRequest(course.id);
                            showToast('Discarded pending edit request. Live course stays unchanged.', 'info');
                            await loadAll();
                          }}
                          className="rounded-lg border border-[#E2D8C8] px-3 py-1.5 text-xs text-[#5E5044] hover:text-[#231B15]"
                        >
                          Discard Edit
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setCertificateCourse(course)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#8C6239]/35 bg-[#F3EDE2] px-3 py-1.5 text-xs font-medium text-[#8C6239] hover:bg-[#EAE1D2]"
                    >
                      <Award className="h-3.5 w-3.5" />
                      Certificates
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCourse(course);
                        setShowCreatorModal(true);
                      }}
                      className="rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                    >
                      {hasPendingEdit ? 'Edit Pending Request' : 'Manage Course'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirm(course)}
                      className="rounded-lg border border-[#C86D51]/40 px-2.5 py-1.5 text-xs text-[#A1452C] hover:bg-[#FDF3EF]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Course Classroom Modal (In-Website Lesson 1..N Viewer) */}
      {selectedCourse && (
        <CourseClassroomModal
          course={selectedCourse}
          isEnrolled={enrolledCourseIds.has(selectedCourse.id)}
          isOwner={user?.uid === selectedCourse.creatorId}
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
            ? `Spend ${purchaseConfirm.price} SkillCoins to unlock "${purchaseConfirm.title}"? Your current balance is ${wallet?.balance ?? 0} SC.`
            : ''
        }
        confirmLabel={`Pay ${purchaseConfirm?.price ?? 0} SkillCoins`}
        busy={busyEnroll}
        onConfirm={() => purchaseConfirm && void executeEnrollment(purchaseConfirm)}
        onCancel={() => setPurchaseConfirm(null)}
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

  const [storageReady, setStorageReady] = useState<boolean | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getPrivateCourseStorageStatus()
      .then((info) => setStorageReady(info.ready))
      .catch(() => setStorageReady(null));
  }, []);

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
        setPreviewVideoUrl(uploaded.url);
        setPreviewVideoName(uploaded.displayName);
        showToast(
          `Uploaded trailer "${uploaded.displayName}" to the server.`,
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
      setLessons((prev) =>
        prev.map((l) => {
          if (l.localKey !== localKey) return l;
          if (variant === 'alt') {
            return { ...l, altMediaUrl: uploaded.url };
          }
          const inferredType = inferLessonTypeFromFilename(uploaded.displayName, uploaded.url);
          return {
            ...l,
            mediaUrl: uploaded.url,
            filename: uploaded.displayName,
            contentType:
              l.contentType === 'article' && file.type
                ? inferredType
                : l.contentType,
          };
        })
      );
      showToast(
        `Uploaded "${uploaded.displayName}" to the server.`,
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
      className="fixed inset-0 z-[60] flex items-end justify-center bg-[#231B15]/55 sm:items-center sm:p-6"
    >
      <div className="lg-modal relative max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-t-[28px] p-5 sm:max-h-[90vh] sm:rounded-[28px] sm:p-8">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close course editor"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-[#5E5044] hover:bg-[#F3EDE2]"
        >
          <X className="h-4 w-4" />
        </button>

        <h2 className="pr-10 font-serif-display text-2xl font-semibold text-[#231B15]">
          {requiresChangeApproval
            ? 'Request Course Changes'
            : initial
            ? 'Manage Course & Lessons'
            : 'Publish a Course'}
        </h2>
        {(isAdmin || isOwner) && initial?.id && (
          <div className="mt-2 flex items-center gap-2">
            <span className="font-mono-tabular inline-flex items-center gap-1.5 rounded-md border border-[#8C6239]/40 bg-[#F3EDE2] px-2.5 py-1 text-xs text-[#8C6239]">
              Course ID: <strong className="text-[#231B15]">{initial.id}</strong>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(initial.id);
                  showToast(`Copied Course ID: ${initial.id}`, 'info');
                }}
                className="p-0.5 text-[#8C6239] hover:text-[#231B15]"
                title="Copy Course ID"
              >
                <Copy className="h-3 w-3" />
              </button>
            </span>
          </div>
        )}
        <p className="mt-1 pr-6 text-xs leading-relaxed text-[#5E5044]">
          Build structured lessons (Lesson 1, Lesson 2, ...) that stream directly inside SkillSwap with protected playback—no file downloads needed.
        </p>

        {requiresChangeApproval && (
          <div className="mt-3 rounded-lg border border-[#8C6239]/35 bg-[#F3EDE2] px-3.5 py-2.5 text-xs text-[#231B15]">
            <p className="font-semibold text-[#8C6239]">
              {seedFromPending ? 'Editing Your Pending Change Request' : 'Live Course Change Approval'}
            </p>
            <p className="mt-0.5 text-[#5E5044]">
              Every edit sends a review request to the Owner and Admins. Other users will keep seeing the unchanged live course until these changes are approved.
            </p>
          </div>
        )}

        {storageReady === false && (
          <div className="mt-3 rounded-lg border border-[#8C6239]/30 bg-[#F3EDE2] px-3.5 py-2.5 text-xs text-[#5E5044]">
            SkillSwap Cloud Media Storage is currently initializing. You can write text lessons now or retry media uploads shortly.
          </div>
        )}

        {uploadError && (
          <div className="mt-3 rounded-lg border border-[#C86D51]/40 bg-[#FDF3EF] px-3.5 py-2.5 text-xs text-[#7B321C]">
            {uploadError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Course Title</label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Ceramic Glaze Chemistry for Studio Potters"
              className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Level</label>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as CourseLevel)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
              >
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5E5044]">Price (0–50 SC)</label>
              <input
                type="number"
                min={0}
                max={50}
                required
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                className="font-mono-tabular mt-1 min-h-[42px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Course Description</label>
            <textarea
              required
              minLength={10}
              maxLength={2400}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5E5044]">Syllabus Summary (optional — auto-built from lessons if left blank)</label>
            <textarea
              rows={2}
              maxLength={2000}
              value={syllabusSummary}
              onChange={(e) => setSyllabusSummary(e.target.value)}
              placeholder="Lesson 1: Foundations · Lesson 2: Guided Walkthrough..."
              className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-sm"
            />
          </div>

          {/* Course Cover & Optional Trailer */}
          <div className="space-y-3.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-4">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs font-semibold text-[#231B15]">Course Cover &amp; Trailer</p>
              <span className="whitespace-nowrap text-[11px] text-[#847566]">Direct gallery upload</span>
            </div>

            <div className="rounded-lg border border-[#E2D8C8] bg-white p-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <img
                    src={thumbnailUrl || GENERATED_IMAGES.designCraft}
                    alt={title ? `Course cover preview for ${title}` : 'Course cover image preview on SkillSwap'}
                    referrerPolicy="no-referrer"
                    className="h-14 w-20 shrink-0 rounded-md border border-[#E2D8C8] bg-[#F3EDE2] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-[#231B15]">Course Cover Image</p>
                    <p className="mt-0.5 truncate text-[11px] text-[#5E5044]">{thumbnailName}</p>
                  </div>
                </div>
                <label className="inline-flex min-h-[40px] w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] sm:w-auto">
                  <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                  <span>{uploadingTarget === 'thumbnail' ? `Uploading ${uploadPct}%` : 'Choose from Gallery'}</span>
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
              </div>
            </div>

            <div className="rounded-lg border border-[#E2D8C8] bg-white p-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-[#231B15]">Course Intro Trailer Video (optional)</p>
                  <p className="mt-0.5 truncate text-[11px] text-[#5E5044]">
                    {previewVideoUrl
                      ? previewVideoName || 'Intro video uploaded'
                      : 'Plays inside protected Lesson Player with quality & speed controls (max 100 MB)'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  {previewVideoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewVideoUrl('');
                        setPreviewVideoName('');
                      }}
                      className="min-h-[40px] rounded-lg border border-[#E2D8C8] px-3 py-2 text-[11px] text-[#A1452C] hover:bg-[#FDF3EF]"
                    >
                      Remove
                    </button>
                  )}
                  <label className="inline-flex min-h-[40px] flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2] sm:flex-initial">
                    <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                    <span>
                      {uploadingTarget === 'preview'
                        ? `Uploading ${uploadPct}%`
                        : previewVideoUrl
                        ? 'Replace Trailer'
                        : 'Upload Trailer'}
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
                </div>
              </div>
              {previewVideoUrl && uploadingTarget !== 'preview' && (
                <div className="mt-3">
                  <ProtectedVideoPlayer
                    src={previewVideoUrl}
                    poster={thumbnailUrl}
                    title="Course Intro Trailer"
                    compact
                  />
                </div>
              )}
            </div>
          </div>

          {/* Private Course Release Files (ZIPs, PDFs, Videos) */}
          <CourseFilesManager
            courseId={stableCourseId}
            courseTitle={title}
            coursePrice={price}
            courseStatus={initial?.status || 'draft'}
            mode="creator"
            canManage={true}
            canDownload={true}
          />

          {/* Multi-Lesson Classroom Curriculum Builder */}
          <div className="space-y-3.5 rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#231B15]">
                  Course Lessons ({lessons.length})
                </p>
                <p className="text-[11px] text-[#5E5044]">
                  Add Lesson 1, Lesson 2, and beyond. Everything renders natively inside your SkillSwap classroom.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLessons((prev) => [...prev, makeEmptyLessonDraft(prev.length)])}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#231B15] px-3 py-1.5 text-xs font-medium text-[#FAF7F2] hover:bg-[#3A2E25]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Lesson {lessons.length + 1}
              </button>
            </div>

            {loadingLessons ? (
              <div className="h-28 animate-pulse rounded-lg border border-[#E2D8C8] bg-white/70" />
            ) : (
              <div className="space-y-3">
                {lessons.map((lesson, idx) => {
                  const isUploadingPrimary = uploadingTarget === `${lesson.localKey}:primary`;
                  const isUploadingAlt = uploadingTarget === `${lesson.localKey}:alt`;
                  return (
                    <div
                      key={lesson.localKey}
                      className="space-y-3 rounded-xl border border-[#E2D8C8] bg-white p-3.5 sm:p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2D8C8]/70 pb-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular text-xs font-semibold text-[#8C6239]">
                            Lesson {idx + 1}
                          </span>
                          {(isAdmin || isOwner) && lesson.id && (
                            <span className="font-mono-tabular inline-flex items-center gap-1 rounded bg-[#F3EDE2] px-2 py-0.5 text-[10px] text-[#5E5044]">
                              Lesson ID: <strong className="text-[#231B15]">{lesson.id}</strong>
                              <button
                                type="button"
                                onClick={() => {
                                  void navigator.clipboard.writeText(lesson.id!);
                                  showToast(`Copied Lesson ID: ${lesson.id}`, 'info');
                                }}
                                className="p-0.5 text-[#8C6239] hover:text-[#231B15]"
                                title="Copy Lesson ID"
                              >
                                <Copy className="h-2.5 w-2.5" />
                              </button>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveLesson(idx, -1)}
                            aria-label={`Move Lesson ${idx + 1} up`}
                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2D8C8] text-[#5E5044] hover:bg-[#FAF7F2] disabled:opacity-35"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === lessons.length - 1}
                            onClick={() => moveLesson(idx, 1)}
                            aria-label={`Move Lesson ${idx + 1} down`}
                            className="flex h-8 w-8 items-center justify-center rounded-md border border-[#E2D8C8] text-[#5E5044] hover:bg-[#FAF7F2] disabled:opacity-35"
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
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#C86D51]/40 text-[#A1452C] hover:bg-[#FDF3EF]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#5E5044]">
                            Lesson Title
                          </label>
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={120}
                            value={lesson.title}
                            onChange={(e) => updateLesson(lesson.localKey, { title: e.target.value })}
                            placeholder={`Lesson ${idx + 1} title`}
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#5E5044]">
                            Lesson Format
                          </label>
                          <select
                            value={lesson.contentType}
                            onChange={(e) =>
                              updateLesson(lesson.localKey, {
                                contentType: e.target.value as LessonContentType,
                              })
                            }
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium"
                          >
                            <option value="video">Video Lesson</option>
                            <option value="article">Written Lesson</option>
                            <option value="document">In-Site Document / PDF</option>
                            <option value="image">Visual Plate / Image</option>
                            <option value="audio">Audio Walkthrough</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <label className="block text-[11px] font-medium text-[#5E5044]">
                            Duration / Study Time (optional)
                          </label>
                          <input
                            type="text"
                            maxLength={40}
                            value={lesson.durationLabel}
                            onChange={(e) =>
                              updateLesson(lesson.localKey, { durationLabel: e.target.value })
                            }
                            placeholder="e.g. 08:30 or 6 min read"
                            className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-1.5 text-xs"
                          />
                        </div>

                        <div className="flex items-end pb-1">
                          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#231B15]">
                            <input
                              type="checkbox"
                              checked={lesson.isFreePreview}
                              onChange={(e) =>
                                updateLesson(lesson.localKey, { isFreePreview: e.target.checked })
                              }
                              className="h-4 w-4 rounded border-[#E2D8C8]"
                            />
                            Allow as Free Preview Lesson
                          </label>
                        </div>
                      </div>

                      {lesson.contentType !== 'article' && (
                        <div className="space-y-2.5 rounded-lg border border-[#E2D8C8]/80 bg-[#FAF7F2] p-3">
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-[#231B15]">
                                {lesson.contentType === 'video'
                                  ? 'Lesson Video Stream (HD)'
                                  : lesson.contentType === 'audio'
                                  ? 'Lesson Audio File'
                                  : lesson.contentType === 'image'
                                  ? 'Lesson Study Image'
                                  : 'In-Site PDF / Document'}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-[#5E5044]">
                                {lesson.mediaUrl
                                  ? `Uploaded: ${lesson.filename || 'Lesson media attached'}`
                                  : 'Upload directly from your device — streams inside site with zero downloads'}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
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
                                  className="min-h-[38px] rounded-lg border border-[#E2D8C8] px-2.5 py-1.5 text-[11px] text-[#A1452C] hover:bg-[#FDF3EF]"
                                >
                                  Clear
                                </button>
                              )}
                              <label className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2D8C8] bg-white px-3 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]">
                                {lesson.contentType === 'video' ? (
                                  <Video className="h-3.5 w-3.5 text-[#8C6239]" />
                                ) : (
                                  <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                                )}
                                <span>
                                  {isUploadingPrimary
                                    ? `Uploading ${uploadPct}%`
                                    : lesson.mediaUrl
                                    ? 'Replace Media'
                                    : 'Upload Media'}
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

                          {lesson.contentType === 'video' && lesson.mediaUrl && (
                            <div className="space-y-2 border-t border-[#E2D8C8]/70 pt-2.5">
                              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                <p className="text-[11px] text-[#5E5044]">
                                  {lesson.altMediaUrl
                                    ? 'Data-Saver (480p) stream attached'
                                    : 'Optional: Upload a 480p Data-Saver stream for adaptive quality switching'}
                                </p>
                                <label className="inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E2D8C8] bg-white px-2.5 py-1 text-[11px] font-medium text-[#231B15] hover:bg-[#F3EDE2]">
                                  <Upload className="h-3 w-3 text-[#8C6239]" />
                                  <span>
                                    {isUploadingAlt
                                      ? `Uploading ${uploadPct}%`
                                      : lesson.altMediaUrl
                                      ? 'Replace 480p Stream'
                                      : 'Add 480p Stream'}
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

                      {/* Attached Study Assets & Files (Up to 10 Assets per lesson) */}
                      <div className="space-y-2 rounded-lg border border-[#E2D8C8]/80 bg-[#FAF7F2] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#231B15]">
                              <Paperclip className="h-3.5 w-3.5 text-[#8C6239]" />
                              <span>Lesson Study Assets ({lesson.assets?.length || 0}/10)</span>
                            </p>
                            <p className="text-[11px] text-[#5E5044]">
                              Upload up to 10 supplementary files per lesson (extra videos, audio, PDF guides, exercise files, images).
                            </p>
                          </div>
                          {(lesson.assets?.length || 0) < 10 && (
                            <label className="inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#E2D8C8] bg-white px-3 py-1 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]">
                              <Upload className="h-3.5 w-3.5 text-[#8C6239]" />
                              <span>
                                {uploadingTarget === `${lesson.localKey}:asset`
                                  ? `Uploading ${uploadPct}%`
                                  : 'Upload Asset'}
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

                        {lesson.assets && lesson.assets.length > 0 ? (
                          <div className="mt-2 space-y-1.5">
                            {lesson.assets.map((asset, aIdx) => (
                              <div
                                key={asset.id || aIdx}
                                className="flex items-center justify-between gap-2 rounded-md border border-[#E2D8C8] bg-white px-2.5 py-1.5 text-xs text-[#231B15]"
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  <span className="font-mono-tabular flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#F3EDE2] text-[10px] font-semibold text-[#8C6239]">
                                    {aIdx + 1}
                                  </span>
                                  <span className="truncate font-medium">{asset.name}</span>
                                  {asset.type && (
                                    <span className="shrink-0 rounded bg-[#FAF7F2] px-1.5 py-0.5 text-[10px] text-[#5E5044] border border-[#E2D8C8]/60 capitalize">
                                      {asset.type}
                                    </span>
                                  )}
                                  {asset.size ? (
                                    <span className="shrink-0 text-[10px] text-[#847566]">
                                      {(asset.size / (1024 * 1024)).toFixed(1)} MB
                                    </span>
                                  ) : null}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeLessonAsset(lesson.localKey, asset.id)}
                                  aria-label={`Remove asset ${asset.name}`}
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#A1452C] hover:bg-[#FDF3EF]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] italic text-[#847566]">
                            No extra assets attached yet. You can attach up to 10 files to this lesson.
                          </p>
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-[#5E5044]">
                          Lesson Reading Content &amp; Notes (shown directly inside the website)
                        </label>
                        <textarea
                          rows={3}
                          maxLength={15000}
                          value={lesson.notes}
                          onChange={(e) => updateLesson(lesson.localKey, { notes: e.target.value })}
                          placeholder="Write step-by-step instructions, key takeaways, or reading text for this lesson..."
                          className="mt-1 w-full rounded-lg border border-[#E2D8C8] bg-[#FAF7F2] px-3 py-2 text-xs leading-relaxed"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {!requiresChangeApproval && (
            <label className="flex items-center gap-2.5 py-1 text-xs text-[#5E5044]">
              <input
                type="checkbox"
                checked={saveAsDraft}
                onChange={(e) => setSaveAsDraft(e.target.checked)}
                className="h-4 w-4 rounded border-[#E2D8C8]"
              />
              Save as private draft instead of sending for admin approval
            </label>
          )}

          {!saveAsDraft && (
            <div className="rounded-lg border border-[#8C6239]/25 bg-[#F3EDE2]/70 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5E5044]">
              {requiresChangeApproval
                ? 'Submitting sends your proposed changes to the Owner and Admins. The previous approved version stays live for everyone else until approved.'
                : 'Every new course sends a review request to the Owner and Admins. Nobody else can see, enroll in, or purchase your course until it is approved.'}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2.5 border-t border-[#E2D8C8] pt-4 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-[#E2D8C8] px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingTarget !== null}
              className="min-h-[42px] rounded-lg bg-[#231B15] px-5 py-2 text-sm font-medium text-white hover:bg-[#3A2E25] disabled:opacity-50"
            >
              {saving
                ? 'Saving...'
                : requiresChangeApproval
                ? seedFromPending
                  ? 'Update Pending Request'
                  : 'Request Change Approval'
                : saveAsDraft
                ? 'Save Draft'
                : initial
                ? 'Resubmit for Approval'
                : 'Submit Course'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
