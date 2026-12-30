import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  CalendarClock,
  Check,
  Clock,
  FileVideo,
  Flag,
  Lock,
  Search,
  Send,
  ShieldCheck,
  Star,
} from 'lucide-react';
import { useAuth } from '@/src/contexts/AuthContext';
import { useToast } from '@/src/components/ui/Toast';
import { MemberAvatar } from '@/src/components/ui/MemberAvatar';
import {
  MemberNameBadges,
  resolveMemberBadgeState,
} from '@/src/components/ui/MemberBadges';
import { ProtectedVideoPlayer } from '@/src/components/ui/ProtectedVideoPlayer';
import { SkillDemoVerificationModal } from '@/src/components/skills/SkillDemoVerificationModal';
import { RateTargetPanel, StarRatingBadge } from '@/src/components/ratings/StarRating';
import { ScheduledLessonsPanel } from '@/src/components/messages/ScheduledLessonsPanel';
import {
  buildRatingSummaryMap,
  computeRemainingSwapSeconds,
  formatSwapQuotaDuration,
  makeRatingTargetKey,
} from '@/src/lib/ratingsAndQuota';
import {
  computeScheduledLessonWindowMs,
  createSafetyReport,
  listPublicRatings,
  listVerifiedMemberBadges,
  respondToScheduledVideoLesson,
  sendMessage,
  subscribeToConversationScheduledLessons,
  subscribeToConversations,
  subscribeToMessages,
  subscribeToMySkillVerification,
  subscribeToTodayVideoQuota,
  toggleBlockConversation,
} from '@/src/services/firestoreService';
import type {
  ChatMessage,
  Conversation,
  RatingSummary,
  ScheduledVideoLesson,
  SkillDemoVerification,
  VerifiedMember,
  VideoSwapQuota,
} from '@/src/types';

interface MessagesPageProps {
  initialConversationId?: string | null;
  onOpenAuth: () => void;
}

export function MessagesPage({ initialConversationId, onOpenAuth }: MessagesPageProps) {
  const { user, profile, isDemo, isAdmin, isOwner } = useAuth();
  const { showToast } = useToast();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [scheduledLessons, setScheduledLessons] = useState<ScheduledVideoLesson[]>([]);
  const [badgesMap, setBadgesMap] = useState<Map<string, VerifiedMember>>(new Map());
  const [ratingSummaries, setRatingSummaries] = useState<Map<string, RatingSummary>>(new Map());
  const [myVerification, setMyVerification] = useState<SkillDemoVerification | null>(null);
  const [todayQuota, setTodayQuota] = useState<VideoSwapQuota | null>(null);

  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [busyInviteId, setBusyInviteId] = useState<string | null>(null);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [mobileShowChat, setMobileShowChat] = useState(Boolean(initialConversationId));
  const [showLessonsPanel, setShowLessonsPanel] = useState(false);
  const [showRatingPanel, setShowRatingPanel] = useState(false);
  const [showDemoModal, setShowDemoModal] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedId(initialConversationId);
      setMobileShowChat(true);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!user || isDemo) {
      setConversations([]);
      setMyVerification(null);
      setTodayQuota(null);
      setLoadingThreads(false);
      return;
    }
    setLoadingThreads(true);
    const unsubConvs = subscribeToConversations(
      user.uid,
      (list) => {
        setConversations(list);
        setLoadingThreads(false);
        if (!selectedId && list.length > 0) {
          setSelectedId(list[0].id);
        }
      },
      () => setLoadingThreads(false)
    );
    const unsubVerif = subscribeToMySkillVerification(user.uid, setMyVerification);
    const unsubQuota = subscribeToTodayVideoQuota(user.uid, setTodayQuota);
    void Promise.all([listVerifiedMemberBadges(), listPublicRatings()]).then(([badges, ratings]) => {
      setBadgesMap(badges);
      setRatingSummaries(buildRatingSummaryMap(ratings));
    });

    return () => {
      unsubConvs();
      unsubVerif();
      unsubQuota();
    };
  }, [user?.uid, isDemo]);

  useEffect(() => {
    if (!user || isDemo || !selectedId) {
      setMessages([]);
      setScheduledLessons([]);
      return;
    }
    const unsubMsgs = subscribeToMessages(selectedId, (list) => {
      setMessages(list);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    });
    const unsubLessons = subscribeToConversationScheduledLessons(
      user.uid,
      selectedId,
      setScheduledLessons
    );
    setShowRatingPanel(false);
    return () => {
      unsubMsgs();
      unsubLessons();
    };
  }, [user?.uid, isDemo, selectedId]);

  if (!user || isDemo) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 pb-24 text-center sm:px-6 sm:py-24">
        <h1 className="text-4xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-5xl">
          Direct Messages
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[var(--text-umber)]">
          Sign in with your SkillSwap account for private, real-time messaging and verified-only scheduled video lessons.
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="mt-7 rounded-full bg-[var(--lg-cta-bg)] px-7 py-2.5 text-sm font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)]"
        >
          Sign In to Open Messages
        </button>
      </div>
    );
  }

  const activeConv = conversations.find((c) => c.id === selectedId) || null;
  const getOtherInfo = (c: Conversation) => {
    const isA = c.participantA === user.uid;
    return {
      uid: isA ? c.participantB : c.participantA,
      name: isA ? c.participantBName : c.participantAName,
    };
  };

  const selfBadgeState = resolveMemberBadgeState(badgesMap.get(user.uid), {
    isOwner,
    isAdmin,
    isVerified: myVerification?.status === 'approved',
  });
  const selfVerified = selfBadgeState.isVerified;

  const activeOther = activeConv ? getOtherInfo(activeConv) : null;
  const partnerBadgeState = activeOther
    ? resolveMemberBadgeState(badgesMap.get(activeOther.uid))
    : { roleBadge: 'member' as const, isVerified: false };
  const partnerVerified = partnerBadgeState.isVerified;
  const bothVerified = selfVerified && partnerVerified;
  const partnerRatingSummary = activeOther
    ? ratingSummaries.get(makeRatingTargetKey('user', activeOther.uid)) || null
    : null;
  const remainingSwapSec = computeRemainingSwapSeconds(todayQuota);

  const filteredConvs = conversations.filter((c) => {
    const other = getOtherInfo(c);
    return !search.trim() || other.name.toLowerCase().includes(search.trim().toLowerCase());
  });

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !draft.trim() || sending) return;
    if (activeConv.blockedBy) {
      showToast('This conversation is currently blocked.', 'error');
      return;
    }
    const other = getOtherInfo(activeConv);
    setSending(true);
    const textToSend = draft;
    setDraft('');
    try {
      await sendMessage({
        conversationId: activeConv.id,
        senderId: user.uid,
        senderName: profile?.displayName || user.displayName || 'Member',
        recipientId: other.uid,
        text: textToSend,
      });
    } catch (err) {
      setDraft(textToSend);
      showToast(err instanceof Error ? err.message : 'Failed to send message.', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleRespondToInvite = async (
    lesson: ScheduledVideoLesson,
    action: 'accept' | 'decline'
  ) => {
    if (!activeOther) return;
    setBusyInviteId(lesson.id);
    try {
      const nextStatus = await respondToScheduledVideoLesson({
        lesson,
        actorUid: user.uid,
        actorName: profile?.displayName || user.displayName || 'Member',
        action,
      });
      if (action === 'decline') {
        showToast('Lesson invite declined.', 'info');
      } else if (nextStatus === 'scheduled') {
        showToast('Both accepted! Lesson confirmed for its scheduled window.', 'success');
      } else {
        showToast(`You accepted. Waiting for ${activeOther.name} to tap Accept.`, 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to respond to lesson invite.', 'error');
    } finally {
      setBusyInviteId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 px-0 sm:px-6 lg:px-8">
      <div className="grid h-[calc(100dvh-124px)] min-h-[420px] w-full min-w-0 overflow-hidden border-t border-[var(--lg-border)] bg-[var(--lg-surface)] sm:my-4 sm:h-[calc(100dvh-100px)] sm:rounded-2xl sm:border md:grid-cols-12">
        {/* Left Clean Inbox Sidebar */}
        <aside
          className={`${
            mobileShowChat && activeConv ? 'hidden md:flex' : 'flex'
          } h-full min-w-0 flex-col overflow-hidden border-b border-[var(--lg-border)] md:col-span-4 md:border-b-0 md:border-r`}
        >
          <div className="shrink-0 px-4 pb-3.5 pt-4 sm:px-5">
            <div className="flex items-baseline justify-between gap-2">
              <h1 className="text-xl font-semibold tracking-[-0.03em] text-[var(--text-espresso)] sm:text-2xl">
                Messages
              </h1>
              <span className="font-mono-tabular shrink-0 text-[11px] font-medium text-[var(--text-muted)]">
                {formatSwapQuotaDuration(remainingSwapSec)} left
              </span>
            </div>
            <div className="relative mt-3.5">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search threads..."
                className="w-full min-w-0 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] py-2 pl-9 pr-4 text-xs text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)]"
              />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-4">
            {loadingThreads ? (
              <div className="p-4 text-xs text-[var(--text-muted)]">Loading conversations...</div>
            ) : filteredConvs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-umber)]">
                No conversations yet. Message any creator or mentor from Discover!
              </div>
            ) : (
              filteredConvs.map((conv) => {
                const other = getOtherInfo(conv);
                const selected = conv.id === selectedId;
                const badge = resolveMemberBadgeState(badgesMap.get(other.uid));
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(conv.id);
                      setMobileShowChat(true);
                    }}
                    className={`flex w-full min-w-0 items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--lg-surface-subtle)]'
                        : 'hover:bg-[var(--lg-surface-hover)]'
                    }`}
                  >
                    <MemberAvatar
                      name={other.name}
                      seed={other.uid}
                      size={40}
                      interactive={false}
                      className="shrink-0 ring-1 ring-[var(--lg-border)]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-sm font-semibold tracking-[-0.01em] text-[var(--text-espresso)]">
                        <span className="truncate">{other.name}</span>
                        <MemberNameBadges
                          roleBadge={badge.roleBadge}
                          isVerified={badge.isVerified}
                        />
                      </p>
                      <p className="mt-0.5 truncate text-xs text-[var(--text-umber)]">
                        {conv.lastMessage || 'Start your conversation'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Clean Conversation Stream */}
        <section
          className={`${
            mobileShowChat && activeConv ? 'flex' : 'hidden md:flex'
          } h-full min-w-0 flex-col overflow-hidden md:col-span-8`}
        >
          {activeConv && activeOther ? (
            <>
              <div className="flex shrink-0 flex-col gap-2.5 border-b border-[var(--lg-border)] px-3.5 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="min-h-[34px] shrink-0 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] md:hidden"
                  >
                    Back
                  </button>
                  <MemberAvatar
                    name={activeOther.name}
                    seed={activeOther.uid}
                    size={38}
                    interactive={false}
                    className="shrink-0 ring-1 ring-[var(--lg-border)]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h2 className="truncate text-sm font-semibold text-[var(--text-espresso)]">
                        {activeOther.name}
                      </h2>
                      <MemberNameBadges
                        roleBadge={partnerBadgeState.roleBadge}
                        isVerified={partnerBadgeState.isVerified}
                      />
                      <StarRatingBadge summary={partnerRatingSummary} />
                    </div>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-[var(--text-muted)]">
                      {bothVerified ? (
                        <span className="truncate font-medium text-[var(--brand-mint-ink)]">
                          Verified swap pair · Upload &amp; schedule 1–2h/day lessons
                        </span>
                      ) : (
                        <>
                          <Lock className="h-3 w-3 shrink-0 text-[var(--brand-coral-ink)]" />
                          <span className="truncate">
                            {!selfVerified
                              ? 'Verify your demo to unlock video lessons'
                              : 'Partner not verified for video lessons yet'}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(() => {
                    const activeLessons = scheduledLessons.filter(
                      (l) => l.status === 'scheduled' || l.status === 'pending_acceptance'
                    ).length;
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setShowLessonsPanel(true);
                          setShowRatingPanel(false);
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-3 py-1 text-xs font-medium text-[var(--text-espresso)] transition-colors hover:bg-[var(--lg-surface-hover)]"
                      >
                        <CalendarClock className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                        <span>Lessons</span>
                        {activeLessons > 0 && (
                          <span className="font-mono-tabular rounded-full bg-[#00D68F] px-1.5 py-0.5 text-[10px] font-bold leading-none text-[#041B16]">
                            {activeLessons}
                          </span>
                        )}
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => setShowRatingPanel((v) => !v)}
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      showRatingPanel
                        ? 'border-amber-500/45 bg-amber-500/14 text-[var(--text-espresso)]'
                        : 'border-[var(--lg-border)] text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)] hover:text-[var(--text-espresso)]'
                    }`}
                  >
                    <Star className="ss-star-color h-3.5 w-3.5" />
                    Rate
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const nextBlocked = activeConv.blockedBy === user.uid ? '' : user.uid;
                      await toggleBlockConversation(activeConv.id, nextBlocked);
                      showToast(nextBlocked ? 'Conversation blocked.' : 'Conversation unblocked.', 'info');
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--text-umber)] hover:bg-[var(--lg-surface-hover)]"
                  >
                    {activeConv.blockedBy ? (
                      <ShieldCheck className="h-3.5 w-3.5" />
                    ) : (
                      <Ban className="h-3.5 w-3.5" />
                    )}
                    {activeConv.blockedBy === user.uid ? 'Unblock' : 'Block'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await createSafetyReport({
                        reporterId: user.uid,
                        targetType: 'message',
                        targetId: activeConv.id,
                        reason: 'Reported direct message conversation',
                        details: `Reported thread with ${activeOther.name}`,
                      });
                      showToast('Conversation reported to moderators.', 'success');
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-full border border-[var(--lg-border)] px-3 py-1 text-xs font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)]"
                  >
                    <Flag className="h-3.5 w-3.5" />
                    Report
                  </button>
                </div>
              </div>

              {showRatingPanel && (
                <div className="shrink-0 border-b border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-3.5 sm:px-5">
                  <RateTargetPanel
                    targetType="user"
                    targetId={activeOther.uid}
                    targetOwnerId={activeOther.uid}
                    targetLabel={activeOther.name}
                    compact
                    onUpdated={(summary) => {
                      setRatingSummaries((prev) => {
                        const next = new Map(prev);
                        next.set(makeRatingTargetKey('user', activeOther.uid), summary);
                        return next;
                      });
                    }}
                  />
                </div>
              )}

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-5 sm:py-5">
                {messages.length === 0 ? (
                  <p className="py-12 text-center text-xs text-[var(--text-muted)]">
                    Send a message below or tap Lessons to upload and schedule a one-time video lesson.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine = m.senderId === user.uid;
                    const isVideoSwap = m.kind === 'video_swap' && Boolean(m.videoUrl);
                    const isLessonInvite = m.kind === 'lesson_invite' && Boolean(m.lessonId);
                    const linkedLesson = isLessonInvite
                      ? scheduledLessons.find((l) => l.id === m.lessonId) || null
                      : null;

                    if (isLessonInvite) {
                      const acceptedBy = linkedLesson?.acceptedBy || [];
                      const iAccepted = acceptedBy.includes(user.uid);
                      const isPending = linkedLesson?.status === 'pending_acceptance';
                      const isConfirmed = linkedLesson?.status === 'scheduled';
                      const isDeclined = linkedLesson?.status === 'declined';
                      const isCancelled = linkedLesson?.status === 'cancelled';
                      const isCompleted = linkedLesson?.status === 'completed';
                      const endLabel = linkedLesson
                        ? computeScheduledLessonWindowMs(
                            linkedLesson.scheduledDate,
                            linkedLesson.startTime,
                            linkedLesson.durationMinutes
                          ).endTimeLabel
                        : '';

                      return (
                        <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className="w-full max-w-[92%] space-y-2.5 rounded-2xl border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] p-3.5 text-xs text-[var(--text-espresso)] sm:max-w-[78%]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-mint-ink)]">
                                <CalendarClock className="h-3.5 w-3.5 shrink-0" />
                                Lesson Invite
                              </span>
                              <span className="font-mono-tabular text-[11px] font-medium text-[var(--text-muted)]">
                                {linkedLesson
                                  ? `${acceptedBy.length}/2 accepted`
                                  : 'Check Lessons'}
                              </span>
                            </div>

                            <p className="text-sm font-semibold leading-snug text-[var(--text-espresso)]">
                              {linkedLesson?.topic || m.swapTopic || 'Scheduled Lesson'}
                            </p>

                            {linkedLesson ? (
                              <>
                                <div className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--text-umber)]">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-[var(--text-muted)]" />
                                    {linkedLesson.scheduledDate} · {linkedLesson.startTime}–{endLabel}
                                  </span>
                                  <span>· {linkedLesson.durationMinutes} min</span>
                                  <span>· Runs once</span>
                                </div>

                                {linkedLesson.videoFilename && (
                                  <p className="inline-flex max-w-full items-center gap-1 text-[11px] text-[var(--text-muted)]">
                                    <FileVideo className="h-3 w-3 shrink-0" />
                                    <span className="truncate">{linkedLesson.videoFilename}</span>
                                  </p>
                                )}

                                {linkedLesson.notes && (
                                  <p className="text-[11px] leading-relaxed text-[var(--text-umber)]">
                                    {linkedLesson.notes}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  {isPending && !iAccepted && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busyInviteId === linkedLesson.id}
                                        onClick={() => void handleRespondToInvite(linkedLesson, 'accept')}
                                        className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#00D68F] px-4 py-1.5 text-xs font-semibold text-[#041B16] transition-opacity hover:opacity-90 disabled:opacity-50"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        Accept
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyInviteId === linkedLesson.id}
                                        onClick={() => void handleRespondToInvite(linkedLesson, 'decline')}
                                        className="min-h-[36px] rounded-full border border-[var(--lg-border)] px-3.5 py-1.5 text-xs font-medium text-[var(--lg-danger-text)] hover:bg-[var(--lg-danger-bg)] disabled:opacity-50"
                                      >
                                        Decline
                                      </button>
                                    </>
                                  )}

                                  {isPending && iAccepted && (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-umber)]">
                                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--brand-mint-ink)]" />
                                      You accepted · Waiting for {activeOther.name} to tap Accept
                                    </span>
                                  )}

                                  {isConfirmed && (
                                    <button
                                      type="button"
                                      onClick={() => setShowLessonsPanel(true)}
                                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-1 text-xs font-semibold text-[var(--lg-cta-text)] hover:bg-[var(--lg-cta-hover)]"
                                    >
                                      <CalendarClock className="h-3.5 w-3.5" />
                                      Both Accepted · Open Lesson
                                    </button>
                                  )}

                                  {isDeclined && (
                                    <span className="text-[11px] font-semibold text-[var(--lg-danger-text)]">
                                      Invite declined
                                    </span>
                                  )}

                                  {isCancelled && (
                                    <span className="text-[11px] font-semibold text-[var(--lg-danger-text)]">
                                      Lesson cancelled
                                    </span>
                                  )}

                                  {isCompleted && (
                                    <span className="text-[11px] font-semibold text-[var(--lg-success-text)]">
                                      Lesson completed
                                    </span>
                                  )}
                                </div>
                              </>
                            ) : (
                              <p className="text-[11px] leading-relaxed text-[var(--text-umber)]">
                                {m.text}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[88%] break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed sm:max-w-[74%] ${
                            isVideoSwap
                              ? mine
                                ? 'border border-[#00D68F]/35 bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                                : 'border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                              : mine
                              ? 'bg-[var(--lg-cta-bg)] text-[var(--lg-cta-text)]'
                              : 'bg-[var(--lg-surface-subtle)] text-[var(--text-espresso)]'
                          }`}
                        >
                          {isVideoSwap && m.videoUrl ? (
                            <div className="space-y-2">
                              {m.swapTopic && (
                                <p className="text-xs font-semibold tracking-tight opacity-95">
                                  {m.swapTopic}
                                </p>
                              )}
                              <div className="overflow-hidden rounded-xl border border-white/10">
                                <ProtectedVideoPlayer
                                  src={m.videoUrl}
                                  title={m.swapTopic || m.videoFilename || 'Swap Video'}
                                  compact
                                />
                              </div>
                              <p className="text-xs leading-relaxed opacity-85">{m.text}</p>
                            </div>
                          ) : (
                            m.text
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              <form
                onSubmit={handleSend}
                className="flex min-w-0 shrink-0 items-center gap-2 border-t border-[var(--lg-border)] bg-[var(--lg-surface)] px-3.5 py-3 sm:gap-2.5 sm:px-5"
              >
                <input
                  type="text"
                  maxLength={2000}
                  disabled={Boolean(activeConv.blockedBy)}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={activeConv.blockedBy ? 'Conversation is blocked' : 'Message...'}
                  className="min-h-[42px] min-w-0 flex-1 rounded-full border border-[var(--lg-border)] bg-[var(--lg-surface-subtle)] px-4 py-2 text-sm text-[var(--text-espresso)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-mint)] disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim() || Boolean(activeConv.blockedBy)}
                  aria-label="Send message"
                  className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--lg-cta-bg)] px-4 py-2 text-sm font-semibold text-[var(--lg-cta-text)] transition-colors hover:bg-[var(--lg-cta-hover)] disabled:opacity-45 sm:px-5"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-[var(--text-muted)]">
              Select a conversation to read messages or schedule a verified video lesson.
            </div>
          )}
        </section>
      </div>

      {activeConv && activeOther && (
        <ScheduledLessonsPanel
          open={showLessonsPanel}
          conversationId={activeConv.id}
          myUid={user.uid}
          myName={profile?.displayName || user.displayName || 'Member'}
          partnerUid={activeOther.uid}
          partnerName={activeOther.name}
          bothVerified={bothVerified}
          selfVerified={selfVerified}
          partnerVerified={partnerVerified}
          blocked={Boolean(activeConv.blockedBy)}
          quota={todayQuota}
          lessons={scheduledLessons}
          onOpenVerification={() => {
            setShowLessonsPanel(false);
            setShowDemoModal(true);
          }}
          onClose={() => setShowLessonsPanel(false)}
        />
      )}

      <SkillDemoVerificationModal
        open={showDemoModal}
        existingVerification={myVerification}
        onClose={() => setShowDemoModal(false)}
      />
    </div>
  );
}
