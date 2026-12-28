import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { GENERATED_IMAGES, OWNER_EMAIL } from '@/src/lib/constants';
import { formatFirestoreErrorMessage } from '@/src/lib/firebase';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { CourseClassroomModal } from '@/src/components/courses/CourseClassroomModal';
import { getAdminStatus } from '@/src/services/apiService';
import {
  adminReviewCourseChangeRequest,
  adminReviewSkillVerification,
  adminSetCourseStatus,
  adminSubscribePendingCourseChanges,
  adminSubscribePendingCourses,
  adminSubscribePendingSkillVerifications,
} from '@/src/services/firestoreService';
import type { Course, CourseChangeRequest, SkillDemoVerification } from '@/src/types';

const PAGE_SIZE = 20;
const MAX_PAGES = 99;

type ApprovalQueueItem =
  | {
      key: string;
      kind: 'new';
      id: string;
      title: string;
      description: string;
      category: string;
      level: Course['level'];
      price: number;
      creatorName: string;
      thumbnailUrl: string;
      createdAtMs: number;
      course: Course;
    }
  | {
      key: string;
      kind: 'change';
      id: string;
      title: string;
      description: string;
      category: string;
      level: Course['level'];
      price: number;
      creatorName: string;
      thumbnailUrl: string;
      createdAtMs: number;
      lessonsCount: number;
      changeRequest: CourseChangeRequest;
      course: Course;
    };

function toMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number') return val;
  return 0;
}

function buildPageList(currentPage: number, totalPages: number): Array<number | 'ellipsis-left' | 'ellipsis-right'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: Array<number | 'ellipsis-left' | 'ellipsis-right'> = [1];
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);

  if (start > 2) pages.push('ellipsis-left');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

export function CourseApprovalsPage() {
  const { user, profile, wallet, isAdmin, isOwner } = useAuth();
  const { showToast } = useToast();

  const [serverVerified, setServerVerified] = useState<boolean | null>(null);
  const [workspaceTab, setWorkspaceTab] = useState<'courses' | 'demos'>('courses');
  const [pendingCourses, setPendingCourses] = useState<Course[]>([]);
  const [pendingChanges, setPendingChanges] = useState<CourseChangeRequest[]>([]);
  const [pendingDemos, setPendingDemos] = useState<SkillDemoVerification[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterKind, setFilterKind] = useState<'all' | 'new' | 'change'>('all');
  const [page, setPage] = useState(1);
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  const [busyKeys, setBusyKeys] = useState<Set<string>>(new Set());
  const [brokenImages, setBrokenImages] = useState<Set<string>>(new Set());
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [expandedDemoUid, setExpandedDemoUid] = useState<string | null>(null);
  const [demoReviewNotes, setDemoReviewNotes] = useState<Record<string, string>>({});
  const [busyDemoUids, setBusyDemoUids] = useState<Set<string>>(new Set());

  const [previewModal, setPreviewModal] = useState<{
    course: Course;
    source: 'courses' | 'courseChangeRequests';
    banner: string;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setServerVerified(false);
      return;
    }
    const ownerEmailMatch = Boolean(user.email && user.email.toLowerCase() === OWNER_EMAIL);
    getAdminStatus()
      .then((res) => {
        setServerVerified(res.isAdmin || res.isOwner || ownerEmailMatch);
      })
      .catch(() => {
        setServerVerified(ownerEmailMatch || isAdmin);
      });
  }, [user?.uid, user?.email, isAdmin]);

  useEffect(() => {
    if (!serverVerified) return;
    setLoading(true);
    let gotCourses = false;
    let gotChanges = false;
    let gotDemos = false;
    const markReady = () => {
      if (gotCourses && gotChanges && gotDemos) setLoading(false);
    };

    const unsubCourses = adminSubscribePendingCourses((list) => {
      setPendingCourses(list);
      gotCourses = true;
      markReady();
    });
    const unsubChanges = adminSubscribePendingCourseChanges((list) => {
      setPendingChanges(list);
      gotChanges = true;
      markReady();
    });
    const unsubDemos = adminSubscribePendingSkillVerifications((list) => {
      setPendingDemos(list);
      gotDemos = true;
      markReady();
    });

    return () => {
      unsubCourses();
      unsubChanges();
      unsubDemos();
    };
  }, [serverVerified, refreshNonce]);

  const queueItems = useMemo<ApprovalQueueItem[]>(() => {
    const newItems: ApprovalQueueItem[] = pendingCourses.map((c) => ({
      key: `new:${c.id}`,
      kind: 'new',
      id: c.id,
      title: c.title,
      description: c.description,
      category: c.category,
      level: c.level,
      price: c.price,
      creatorName: c.creatorName,
      thumbnailUrl: c.thumbnailUrl || GENERATED_IMAGES.designCraft,
      createdAtMs: toMillis(c.createdAt),
      course: c,
    }));

    const changeItems: ApprovalQueueItem[] = pendingChanges.map((req) => ({
      key: `change:${req.courseId}`,
      kind: 'change',
      id: req.courseId,
      title: req.title,
      description: req.description,
      category: req.category,
      level: req.level,
      price: req.price,
      creatorName: req.creatorName,
      thumbnailUrl: req.thumbnailUrl || GENERATED_IMAGES.designCraft,
      createdAtMs: toMillis(req.updatedAt || req.createdAt),
      lessonsCount: req.lessonsCount,
      changeRequest: req,
      course: {
        id: req.courseId,
        creatorId: req.creatorId,
        creatorName: req.creatorName,
        title: req.title,
        description: req.description,
        category: req.category,
        level: req.level,
        price: req.price,
        thumbnailUrl: req.thumbnailUrl,
        previewVideoUrl: req.previewVideoUrl,
        assetUrl: req.assetUrl,
        assetFilename: req.assetFilename,
        syllabusSummary: req.syllabusSummary,
        status: 'approved',
        uniqueViewsCount: 0,
        enrollmentsCount: 0,
        rewardedMilestones: 0,
        createdAt: req.createdAt,
        updatedAt: req.updatedAt,
      },
    }));

    return [...newItems, ...changeItems]
      .filter((item) => !dismissedKeys.has(item.key))
      .sort((a, b) => {
        if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
        return a.id.localeCompare(b.id);
      });
  }, [pendingCourses, pendingChanges, dismissedKeys]);

  useEffect(() => {
    const activeKeys = new Set<string>([
      ...pendingCourses.map((c) => `new:${c.id}`),
      ...pendingChanges.map((r) => `change:${r.courseId}`),
    ]);
    setDismissedKeys((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (activeKeys.has(k)) next.add(k);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [pendingCourses, pendingChanges]);

  const filteredItems = useMemo(() => {
    if (filterKind === 'all') return queueItems;
    return queueItems.filter((item) => item.kind === filterKind);
  }, [queueItems, filterKind]);

  const totalPending = filteredItems.length;
  const totalPages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(totalPending / PAGE_SIZE)));

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const pageItems = useMemo(() => {
    const start = (page - 1) * PAGE_SIZE;
    return filteredItems.slice(start, start + PAGE_SIZE);
  }, [filteredItems, page]);

  const pageButtons = useMemo(() => buildPageList(page, totalPages), [page, totalPages]);

  const handleDecision = async (item: ApprovalQueueItem, decision: 'approved' | 'rejected') => {
    if (busyKeys.has(item.key)) return;

    setDismissedKeys((prev) => new Set(prev).add(item.key));
    setBusyKeys((prev) => new Set(prev).add(item.key));

    try {
      if (item.kind === 'new') {
        await adminSetCourseStatus(item.id, decision);
        showToast(
          decision === 'approved'
            ? `Approved "${item.title}". Course is now live.`
            : `Denied "${item.title}".`,
          decision === 'approved' ? 'success' : 'info'
        );
      } else {
        await adminReviewCourseChangeRequest(item.id, decision);
        showToast(
          decision === 'approved'
            ? `Approved updates for "${item.title}".`
            : `Denied edit request for "${item.title}".`,
          decision === 'approved' ? 'success' : 'info'
        );
      }
    } catch (err) {
      setDismissedKeys((prev) => {
        const next = new Set(prev);
        next.delete(item.key);
        return next;
      });
      showToast(formatFirestoreErrorMessage(err, 'Unable to update course status.'), 'error');
    } finally {
      setBusyKeys((prev) => {
        const next = new Set(prev);
        next.delete(item.key);
        return next;
      });
    }
  };

  const handleDemoDecision = async (
    item: SkillDemoVerification,
    decision: 'approved' | 'rejected'
  ) => {
    if (!user || busyDemoUids.has(item.uid)) return;
    setBusyDemoUids((prev) => new Set(prev).add(item.uid));
    try {
      const note = (demoReviewNotes[item.uid] || '').trim();
      await adminReviewSkillVerification(item.uid, user.uid, decision, note);
      showToast(
        decision === 'approved'
          ? `${item.displayName} is now verified to offer skills.`
          : `Requested revision for ${item.displayName}'s demo.`,
        decision === 'approved' ? 'success' : 'info'
      );
      if (expandedDemoUid === item.uid) setExpandedDemoUid(null);
    } catch (err) {
      showToast(formatFirestoreErrorMessage(err, 'Unable to update skill verification.'), 'error');
    } finally {
      setBusyDemoUids((prev) => {
        const next = new Set(prev);
        next.delete(item.uid);
        return next;
      });
    }
  };

  if (serverVerified === null) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16 text-center text-sm text-[#5E5044]">
        Verifying administrator authorization...
      </div>
    );
  }

  if (!user || !isAdmin || !serverVerified) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6">
        <ShieldAlert className="mx-auto h-8 w-8 text-[#A1452C]" />
        <h1 className="mt-3 text-3xl font-semibold tracking-[-0.02em] text-[#231B15]">
          Administrator Access Required
        </h1>
        <p className="mt-2 text-sm text-[#5E5044]">
          Moderation Approvals are restricted to the Owner and promoted Administrators.
        </p>
      </div>
    );
  }

  const newCount = queueItems.filter((i) => i.kind === 'new').length;
  const changeCount = queueItems.filter((i) => i.kind === 'change').length;
  const startIndex = totalPending === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(totalPending, page * PAGE_SIZE);

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 px-4 py-10 pb-28 sm:px-6 sm:py-14 sm:pb-20 lg:px-8">
      {/* Editorial Masthead + Underline Tabs */}
      <header className="flex flex-col justify-between gap-6 border-b border-[#E2D8C8] pb-0 sm:flex-row sm:items-end">
        <div className="pb-6">
          <h1 className="text-4xl font-semibold tracking-[-0.035em] text-[#231B15] sm:text-5xl">
            Approvals
          </h1>
          <p className="mt-2 text-sm text-[#5E5044]">
            <span className="font-mono-tabular font-semibold text-[#231B15]">
              {queueItems.length + pendingDemos.length}
            </span>{' '}
            awaiting review · Courses, course updates, and SkillSwapper demo videos.
          </p>
        </div>

        <div className="flex items-end justify-between gap-6 sm:justify-end">
          <nav aria-label="Approval queues" className="flex gap-6">
            <button
              type="button"
              onClick={() => setWorkspaceTab('courses')}
              className={`relative whitespace-nowrap pb-4 text-sm font-medium transition-colors ${
                workspaceTab === 'courses' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
              }`}
            >
              Courses
              <span className="font-mono-tabular ml-1.5 text-xs text-[#847566]">{queueItems.length}</span>
              {workspaceTab === 'courses' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#00D68F]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('demos')}
              className={`relative whitespace-nowrap pb-4 text-sm font-medium transition-colors ${
                workspaceTab === 'demos' ? 'text-[#231B15]' : 'text-[#847566] hover:text-[#231B15]'
              }`}
            >
              Skill Demos
              <span className="font-mono-tabular ml-1.5 text-xs text-[#847566]">{pendingDemos.length}</span>
              {workspaceTab === 'demos' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2.5px] rounded-full bg-[#FF5A36]" />
              )}
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setRefreshNonce((n) => n + 1)}
            aria-label="Refresh pending queue"
            className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2D8C8] text-[#5E5044] transition-colors hover:bg-[#F3EDE2] hover:text-[#231B15]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {workspaceTab === 'demos' ? (
        <div className="divide-y divide-[#E2D8C8]">
          {loading ? (
            <div className="py-16 text-center text-sm text-[#847566]">
              Loading SkillSwapper demo submissions...
            </div>
          ) : pendingDemos.length === 0 ? (
            <div className="py-20 text-center">
              <ShieldCheck className="mx-auto h-7 w-7 text-[#4E5D42]" />
              <h2 className="mt-3 text-lg font-semibold tracking-[-0.02em] text-[#231B15]">
                No pending skill demos
              </h2>
              <p className="mt-1 text-sm text-[#5E5044]">
                Every submitted SkillSwapper verification video has been reviewed.
              </p>
            </div>
          ) : (
            pendingDemos.map((demo) => {
              const isExpanded = expandedDemoUid === demo.uid;
              const isBusy = busyDemoUids.has(demo.uid);
              return (
                <article key={demo.uid} className="py-7">
                  <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                    <div className="flex min-w-0 flex-1 items-start gap-4">
                      <MemberAvatar
                        name={demo.displayName}
                        seed={demo.uid}
                        size={44}
                        className="mt-0.5 shrink-0 ring-1 ring-[#E2D8C8]"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-[#847566]">
                          <span className="font-semibold text-[#8C6239]">Skill Demo</span>
                          <span aria-hidden="true"> · </span>
                          <span>@{demo.username || demo.uid.slice(0, 8)}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono-tabular">{demo.releaseTag}</span>
                        </p>
                        <h2 className="mt-1 text-lg font-semibold tracking-[-0.02em] text-[#231B15]">
                          {demo.displayName}
                        </h2>
                        <p className="mt-1 text-xs text-[#231B15]">
                          <span className="font-medium text-[#8C6239]">Claimed skills: </span>
                          {demo.claimedSkills.join(', ')}
                        </p>
                        {demo.demoNotes && (
                          <p className="mt-1.5 text-sm leading-relaxed text-[#5E5044]">
                            {demo.demoNotes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 pl-[60px] sm:pl-0">
                      <button
                        type="button"
                        onClick={() => setExpandedDemoUid(isExpanded ? null : demo.uid)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#E2D8C8] px-4 py-1.5 text-xs font-medium text-[#231B15] hover:bg-[#F3EDE2]"
                      >
                        <Video className="h-3.5 w-3.5 text-[#8C6239]" />
                        {isExpanded ? 'Hide Video' : 'Watch Demo'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDemoDecision(demo, 'approved')}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#4E5D42] px-4 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDemoDecision(demo, 'rejected')}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#C86D51]/45 px-4 py-1.5 text-xs font-medium text-[#A1452C] hover:bg-[#FDF3EF] disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-5 space-y-4 pl-0 sm:pl-[60px]">
                      <ProtectedVideoPlayer
                        src={demo.videoUrl}
                        title={`${demo.displayName} — ${demo.videoFilename}`}
                      />
                      <div>
                        <label className="block text-xs font-medium text-[#5E5044]">
                          Optional Moderator Note (sent on rejection or kept on record)
                        </label>
                        <input
                          type="text"
                          maxLength={300}
                          value={demoReviewNotes[demo.uid] || ''}
                          onChange={(e) =>
                            setDemoReviewNotes((prev) => ({ ...prev, [demo.uid]: e.target.value }))
                          }
                          placeholder="e.g. Verified live demonstration of React state & CSS craftsmanship."
                          className="mt-1.5 w-full rounded-xl border border-[#E2D8C8] bg-[#FAF7F2] px-3.5 py-2.5 text-sm text-[#231B15] focus:border-[#8C6239] focus:outline-none"
                        />
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 py-5">
            <div className="flex flex-wrap items-center gap-5 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setFilterKind('all');
                  setPage(1);
                }}
                className={filterKind === 'all' ? 'text-[#231B15] underline underline-offset-4' : 'text-[#847566] hover:text-[#231B15]'}
              >
                All ({queueItems.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterKind('new');
                  setPage(1);
                }}
                className={filterKind === 'new' ? 'text-[#231B15] underline underline-offset-4' : 'text-[#847566] hover:text-[#231B15]'}
              >
                New ({newCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterKind('change');
                  setPage(1);
                }}
                className={filterKind === 'change' ? 'text-[#231B15] underline underline-offset-4' : 'text-[#847566] hover:text-[#231B15]'}
              >
                Edits ({changeCount})
              </button>
            </div>
            <span className="text-xs text-[#847566]">Select any course to preview lessons</span>
          </div>

          <div className="divide-y divide-[#E2D8C8] border-t border-[#E2D8C8]">
            {loading ? (
              Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="flex items-center gap-4 py-5">
                  <div className="h-16 w-28 shrink-0 animate-pulse rounded-xl bg-[#F3EDE2] sm:h-20 sm:w-36" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="h-3 w-36 animate-pulse rounded bg-[#F3EDE2]" />
                    <div className="h-4 w-3/4 animate-pulse rounded bg-[#EAE1D2]" />
                  </div>
                </div>
              ))
            ) : totalPending === 0 ? (
              <div className="py-20 text-center">
                <BookOpen className="mx-auto h-7 w-7 text-[#8C6239]" />
                <h2 className="mt-3 text-lg font-semibold tracking-[-0.02em] text-[#231B15]">
                  All caught up
                </h2>
                <p className="mt-1 text-sm text-[#5E5044]">
                  {filterKind === 'all'
                    ? 'There are no pending courses or edit requests waiting for approval right now.'
                    : `No pending ${filterKind === 'new' ? 'new courses' : 'edit requests'} right now.`}
                </p>
              </div>
            ) : (
              <AnimatePresence initial={false} mode="popLayout">
                {pageItems.map((item) => {
                  const imgFailed = brokenImages.has(item.key);
                  const isBusy = busyKeys.has(item.key);
                  const openPreview = () =>
                    setPreviewModal({
                      course: item.course,
                      source: item.kind === 'new' ? 'courses' : 'courseChangeRequests',
                      banner:
                        item.kind === 'new'
                          ? `Previewing pending new course by ${item.creatorName}. Only Owner & Admins can see this until approved.`
                          : `Previewing requested edits by ${item.creatorName}. Live learners still see the unchanged version until approved.`,
                    });

                  return (
                    <motion.article
                      key={item.key}
                      layout
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: 24, transition: { duration: 0.16 } }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="flex items-center gap-3 py-5 sm:gap-5"
                    >
                      <button
                        type="button"
                        onClick={openPreview}
                        aria-label={`Preview ${item.title}`}
                        className="group relative h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-[#F3EDE2] text-left focus-visible:outline-2 focus-visible:outline-[#8C6239] sm:h-20 sm:w-36"
                      >
                        {!imgFailed && item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt={`${item.title} — course review thumbnail`}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenImages((prev) => {
                                const next = new Set(prev);
                                next.add(item.key);
                                return next;
                              })
                            }
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#F3EDE2] to-[#E2D8C8] text-[#8C6239]">
                            <BookOpen className="h-5 w-5" />
                          </div>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={openPreview}
                        className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-[#8C6239]"
                      >
                        <p className="truncate text-xs text-[#847566]">
                          <span className="font-semibold text-[#8C6239]">
                            {item.kind === 'new' ? 'New Course' : 'Course Edit'}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{item.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono-tabular">
                            {item.price === 0 ? 'Free' : `${item.price} SC`}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{item.creatorName}</span>
                        </p>
                        <h2 className="mt-1 truncate text-base font-semibold tracking-[-0.015em] text-[#231B15] hover:text-[#8C6239] sm:text-lg">
                          {item.title}
                        </h2>
                        <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#847566]">
                          <span className="font-mono-tabular truncate">ID: {item.id}</span>
                          <span
                            role="button"
                            tabIndex={0}
                            onClick={(e) => {
                              e.stopPropagation();
                              void navigator.clipboard.writeText(item.id);
                              showToast(`Copied Course ID: ${item.id}`, 'info');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.stopPropagation();
                                void navigator.clipboard.writeText(item.id);
                                showToast(`Copied Course ID: ${item.id}`, 'info');
                              }
                            }}
                            className="inline-flex cursor-pointer items-center text-[#8C6239] hover:text-[#231B15]"
                            title="Copy Course ID"
                          >
                            <Copy className="h-3 w-3" />
                          </span>
                        </div>
                      </button>

                      <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDecision(item, 'approved')}
                          className="inline-flex min-h-[34px] min-w-[82px] items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[#4E5D42] px-4 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5 shrink-0" />
                          <span>Approve</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDecision(item, 'rejected')}
                          className="inline-flex min-h-[34px] min-w-[82px] items-center justify-center gap-1 whitespace-nowrap rounded-full border border-[#C86D51]/45 px-4 py-1.5 text-xs font-medium text-[#A1452C] transition-colors hover:bg-[#FDF3EF] disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5 shrink-0" />
                          <span>Deny</span>
                        </button>
                      </div>
                    </motion.article>
                  );
                })}
              </AnimatePresence>
            )}
          </div>

          {totalPending > 0 && (
            <nav
              aria-label="Course approvals pagination"
              className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-[#E2D8C8] pt-6 sm:flex-row"
            >
              <p className="font-mono-tabular text-xs text-[#5E5044]">
                Showing {startIndex}–{endIndex} of {totalPending} pending
                <span aria-hidden="true" className="mx-1.5 text-[#847566]">·</span>
                Page {page} of {totalPages}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E2D8C8] text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                {pageButtons.map((entry) => {
                  if (entry === 'ellipsis-left' || entry === 'ellipsis-right') {
                    return (
                      <span
                        key={entry}
                        className="font-mono-tabular px-1.5 text-xs text-[#847566]"
                      >
                        …
                      </span>
                    );
                  }
                  const isActive = entry === page;
                  return (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => setPage(entry)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`font-mono-tabular inline-flex h-9 min-w-[36px] items-center justify-center rounded-full px-2.5 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#231B15] text-[#FAF7F2]'
                          : 'border border-[#E2D8C8] text-[#5E5044] hover:bg-[#F3EDE2] hover:text-[#231B15]'
                      }`}
                    >
                      {entry}
                    </button>
                  );
                })}

                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#E2D8C8] text-xs font-medium text-[#231B15] transition-colors hover:bg-[#F3EDE2] disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </nav>
          )}
        </>
      )}

      {previewModal && (
        <CourseClassroomModal
          course={previewModal.course}
          lessonsSource={previewModal.source}
          previewBanner={previewModal.banner}
          isEnrolled={true}
          isOwner={previewModal.course.creatorId === user?.uid}
          isAdmin={true}
          isPlatformOwner={isOwner}
          isDemo={false}
          viewerLabel={profile?.displayName || user?.email || 'Admin'}
          walletBalance={wallet?.balance ?? 0}
          onClose={() => setPreviewModal(null)}
          onEnroll={() => {}}
          onManage={() => setPreviewModal(null)}
          onReport={async () => {}}
        />
      )}
    </div>
  );
}
